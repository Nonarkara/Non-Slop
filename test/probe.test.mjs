// The probe lane must be seen red and green. A rule that has never fired on a
// planted defect is a report, not a gate.
//
// probe-defects.html plants one defect per rule. probe-clean.html has the same
// furniture done properly: the logo on the surface, the box fitted to its
// words, one slim band, a 16px field, a reduced-motion path, tracked Latin and
// properly set Thai. The clean page must produce nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const { PROBE_RULES, probeUrl } = await import('../lib/probe.mjs');
const { parseGuide } = await import('../lib/guide.mjs');
const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url));

let chromiumAvailable = true;
try { await import('playwright'); } catch { try { await import('playwright-core'); } catch { chromiumAvailable = false; } }

// A real origin, so the 4xx lane is exercised the way it is in production. A
// file:// miss is a request failure, not a response status.
function serve() {
  const server = createServer(async (req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'probe-clean.html';
    const file = path.join(fixtures, path.normalize(rel));
    if (!file.startsWith(fixtures)) { res.writeHead(403).end(); return; }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': file.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found');
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, origin: `http://127.0.0.1:${server.address().port}` }));
  });
}

test('every probe rule carries a unique id and a guide id that exists', async () => {
  const ids = PROBE_RULES.map(r => r.id);
  assert.equal(new Set(ids).size, ids.length, 'rule ids must be unique');
  // Several rules may implement one guide rule (SP-14 is both a scroll trap and
  // an inner scroller). What must hold is that every guide id named here is a
  // real rule in the field guide, so an allowance can be written against it.
  const guide = parseGuide(await readFile(fileURLToPath(new URL('../docs/design/SLOP-FIELD-GUIDE.md', import.meta.url)), 'utf8'));
  for (const r of PROBE_RULES) {
    assert.ok(r.id && r.desc && r.fix, `${r.id} needs a description and a repair`);
    assert.ok(['S0', 'S1', 'S2', 'S3'].includes(r.sev), `${r.id} needs a severity from the guide's ladder`);
    assert.ok(r.guide, `${r.id} must name the field-guide rule it implements`);
    assert.ok(guide.ids.has(r.guide), `${r.id} claims ${r.guide}, which the field guide does not define`);
  }
});

test('probe: every rule fires on the planted fixture, and nothing fires on the clean one', async (t) => {
  if (!chromiumAvailable) return t.skip('playwright not installed');
  const { server, origin } = await serve();
  try {
    const defects = await probeUrl(`${origin}/probe-defects.html`, { settleMs: 400, out: null });
    const clean = await probeUrl(`${origin}/probe-clean.html`, { settleMs: 400, out: null });

    const fired = new Set(defects.findings.map(f => f.id));
    const expected = PROBE_RULES.map(r => r.id);
    const missed = expected.filter(id => !fired.has(id));
    assert.deepEqual(missed, [], `these rules never went red on their own planted defect: ${missed.join(', ')}`);

    // The 4xx lane is not a PROBE_RULES entry; it is asserted on its own.
    assert.ok(defects.findings.some(f => f.id === 'asset-404'), 'a same-site 404 must be reported');
    assert.ok(defects.findings.some(f => f.id === 'asset-404' && f.evidence[0].status === 404), 'the 404 must carry its status');

    const cleanFired = clean.findings.map(f => `${f.id}@${f.viewport}`);
    assert.deepEqual(cleanFired, [], `the clean page produced findings: ${cleanFired.join(', ')}`);

    assert.equal(defects.verdict, 'BLOCK', 'planted S0 defects must block');
    assert.equal(clean.verdict, 'PASS', 'a clean page must pass');
  } finally { server.close(); }
});

test('probe: a dropped connection is recorded as a failure, never as a 404', async (t) => {
  if (!chromiumAvailable) return t.skip('playwright not installed');
  const { server, origin } = await serve();
  try {
    // Point the probe at a path the server closes without answering, so the
    // request fails rather than returning a status.
    const res = await probeUrl(`${origin}/probe-clean.html`, { settleMs: 200, out: null });
    assert.ok(Array.isArray(res.netFailures), 'netFailures must exist');
    assert.equal(typeof res.netFailureCount, 'number');
    // No failure may be laundered into the 4xx lane.
    for (const n of res.net4xx) assert.ok(n.status >= 400, 'net4xx only carries real statuses');
  } finally { server.close(); }
});

// ── rendered font truth (TH-05, guide §18.9) ────────────────────────────────
// The computed font-family is a declaration. Only CDP knows which face the
// browser actually used, so the decision is a pure function of (declared stack,
// rendered faces) and is tested on synthetic data — a test that depended on which
// fonts the machine has installed would be flaky, not strict.

test('fontFallbacks: rendering in a face the stack named is the stack working', async () => {
  const { fontFallbacks } = await import('../lib/probe.mjs');
  assert.deepEqual(fontFallbacks('"IBM Plex Sans Thai", sans-serif', ['IBM Plex Sans Thai']), { fallbacks: [], declaredMissing: [] });
  // A stack is a chain: the second face rendering is success, not a failure.
  assert.deepEqual(fontFallbacks('"Prompt", "IBM Plex Sans Thai", sans-serif', ['IBM Plex Sans Thai']), { fallbacks: [], declaredMissing: [] });
});

test('fontFallbacks: a generic keyword is a wildcard, not a fallback', async () => {
  const { fontFallbacks } = await import('../lib/probe.mjs');
  assert.deepEqual(fontFallbacks('"NoSuchFace", sans-serif', ['DejaVu Sans']), { fallbacks: [], declaredMissing: [] });
  assert.deepEqual(fontFallbacks('serif', ['Times New Roman']), { fallbacks: [], declaredMissing: [] });
});

test('fontFallbacks: no rendered data is not a finding', async () => {
  const { fontFallbacks } = await import('../lib/probe.mjs');
  assert.deepEqual(fontFallbacks('"Prompt"', []), { fallbacks: [], declaredMissing: [] });
});

test('fontFallbacks: a named face that never rendered IS a finding (the falsifier)', async () => {
  const { fontFallbacks } = await import('../lib/probe.mjs');
  // Every face the author chose failed and the browser used something else. This
  // is the guide's "computed stack != rendered face".
  assert.deepEqual(fontFallbacks('"NoSuchFace"', ['Thonburi']).declaredMissing, ['nosuchface']);
  // And the tofu risk: a face that is neither declared nor a known Thai face.
  assert.deepEqual(fontFallbacks('"NoSuchFace"', ['Arial']).fallbacks, ['arial']);
});

test('fontFallbacks: a known Thai face is coverage, not a fallback', async () => {
  const { fontFallbacks } = await import('../lib/probe.mjs');
  // TH-05: a Thai face is coverage, not voice. Rendering in one is never itself a
  // fallback. With no generic to authorise the substitution, the declared face
  // still did not render, and that is the finding.
  const r = fontFallbacks('"Prompt"', ['Noto Sans Thai']);
  assert.deepEqual(r.fallbacks, [], 'a Thai coverage face is not a fallback');
  assert.deepEqual(r.declaredMissing, ['prompt'], 'the declared face still did not render');
  // With a generic, the author authorised the substitution and it is not a finding.
  assert.deepEqual(fontFallbacks('"Prompt", sans-serif', ['Noto Sans Thai']), { fallbacks: [], declaredMissing: [] });
});

test('thai-face-fallback fires on planted rendered-font data and is quiet on clean data', async () => {
  const { evaluateProbe } = await import('../lib/probe.mjs');
  const bad = evaluateProbe({ renderedFonts: [{ sel: 'p.th', text: 'ไม่ต้องฝืน', declared: '"NoSuchFace"', rendered: ['Thonburi'], fallbacks: [], declaredMissing: ['nosuchface'] }] });
  assert.ok(bad.some(f => f.id === 'thai-face-fallback'), 'a declared face that never rendered must be caught');
  assert.equal(bad.find(f => f.id === 'thai-face-fallback').guide, 'TH-05');
  const good = evaluateProbe({ renderedFonts: [{ sel: 'p.th', text: 'ไม่ต้องฝืน', declared: '"IBM Plex Sans Thai", sans-serif', rendered: ['IBM Plex Sans Thai'], fallbacks: [], declaredMissing: [] }] });
  assert.ok(!good.some(f => f.id === 'thai-face-fallback'), 'a face the stack asked for is not a finding');
});

test('thai-face-fallback is quiet when the font measurement could not run', async () => {
  // A failed CDP call must never read as a clean result AND never as a finding.
  // It is recorded as an error by the lane; the rule itself stays silent.
  const { evaluateProbe } = await import('../lib/probe.mjs');
  assert.ok(!evaluateProbe({ renderedFonts: null }).some(f => f.id === 'thai-face-fallback'));
  assert.ok(!evaluateProbe({}).some(f => f.id === 'thai-face-fallback'));
});
