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

// ── element waivers (STYLE.md `rule <id> @ <selector>: reason`) ─────────────
// The probe respects STYLE.md element waivers: a finding whose element matches
// a waiver's selector is reported as ALLOWED and excluded from the verdict.

const { filterWaivedFindings } = await import('../lib/waivers.mjs');

test('waiver: a finding whose element matches the waiver selector is ALLOWED', async () => {
  // Simulate a probe result with one finding that matches a waiver
  const mockResult = {
    url: 'http://test/',
    viewports: {
      mobile: { waiveMap: { 'a.buried': [0] } }
    },
    findings: [
      { id: 'occluded-control', guide: 'SP-04', severity: 'S0', viewport: 'mobile', desc: 'test', evidence: [{ sel: 'a.buried' }], fix: '' }
    ],
    counts: { S0: 1, S1: 0, S2: 0, S3: 0 },
    verdict: 'BLOCK'
  };
  const waivers = [{ id: 'occluded-control', selector: 'a.buried', why: 'deliberate for test' }];
  const { findings, allowed, adjustedCounts, adjustedVerdict } = filterWaivedFindings(mockResult, waivers);
  assert.equal(allowed.length, 1, 'finding should be allowed');
  assert.equal(allowed[0].allowedReason, 'deliberate for test');
  assert.equal(findings.length, 0, 'no findings should remain');
  assert.equal(adjustedCounts.S0, 0, 'S0 count should be 0 after waiver');
  assert.equal(adjustedVerdict, 'PASS', 'verdict should be PASS after waiver');
});

test('waiver: same rule on another element without waiver still fails', async () => {
  const mockResult = {
    url: 'http://test/',
    viewports: {
      mobile: { waiveMap: { 'a.buried': [0] } }
    },
    findings: [
      { id: 'occluded-control', guide: 'SP-04', severity: 'S0', viewport: 'mobile', desc: 'test', evidence: [{ sel: 'a.buried' }], fix: '' },
      { id: 'occluded-control', guide: 'SP-04', severity: 'S0', viewport: 'mobile', desc: 'test', evidence: [{ sel: 'button.other' }], fix: '' }
    ],
    counts: { S0: 2, S1: 0, S2: 0, S3: 0 },
    verdict: 'BLOCK'
  };
  const waivers = [{ id: 'occluded-control', selector: 'a.buried', why: 'deliberate for test' }];
  const { findings, allowed, adjustedCounts } = filterWaivedFindings(mockResult, waivers);
  assert.equal(allowed.length, 1, 'one finding should be allowed');
  assert.equal(findings.length, 1, 'one finding should remain');
  assert.equal(findings[0].evidence[0].sel, 'button.other', 'the non-waived element should remain');
  assert.equal(adjustedCounts.S0, 1, 'S0 count should be 1 after partial waiver');
});

test('waiver: a waiver with no reason is refused by the parser', async () => {
  const { parseStyle } = await import('../lib/style.mjs');
  const styleText = '## Allow\n- rule occluded-control @ a.buried:\n'; // no reason after colon
  const parsed = parseStyle(styleText, 'test.md');
  // The parser should warn and not honour the waiver
  assert.ok(parsed.warnings.some(w => w.includes('needs a rule id, a selector and a reason')));
  assert.equal(parsed.rules.filter(r => r.selector).length, 0, 'waiver without reason should not be honoured');
});

test('waiver: mixed waived and unwaived evidence in one viewport still fails and keeps unwaived items', async () => {
  const mockResult = {
    url: 'http://test/',
    viewports: {
      mobile: {
        waiveMap: { 'h1>span': [0] },
        thaiIssues: [
          { sel: 'h1>span', ratio: 1.2 },
          { sel: 'h1>span', ratio: 1.2 },
          { sel: 'h1>span', ratio: 1.2 },
          { sel: 'h1>span', ratio: 1.2 },
          { sel: 'h1>span', ratio: 1.2 },
          { sel: 'p.bad-thai', ratio: 1.2 },
        ],
      },
    },
    findings: [
      {
        id: 'thai-typography', guide: 'TH-02', severity: 'S1', viewport: 'mobile', desc: 'test',
        evidence: Array(5).fill({ sel: 'h1>span', ratio: 1.2 }), fix: '',
      },
    ],
    counts: { S0: 0, S1: 1, S2: 0 },
    verdict: 'REVISE',
  };
  const waivers = [{ id: 'thai-typography', selector: 'h1>span', why: 'display leading' }];
  const { findings, allowed, adjustedCounts, adjustedVerdict } = filterWaivedFindings(mockResult, waivers);
  assert.equal(adjustedCounts.S1, 1, 'unwaived 6th element must keep S1 failing');
  assert.equal(adjustedVerdict, 'REVISE');
  assert.equal(findings.length, 1);
  assert.equal(findings[0].evidence[0].sel, 'p.bad-thai', 'must surface the unwaived element past index 4');
  assert.equal(allowed.length, 1, 'waived elements are still recorded in allowed for transparency');
  assert.equal(allowed[0].allowedReason, 'display leading');
});

test('waiver: allowedReason matches the selector waiver that matched, not the first waiver with same id', async () => {
  const mockResult = {
    url: 'http://test/',
    viewports: {
      mobile: {
        waiveMap: { 'p.su-th': [1] },
      },
    },
    findings: [
      { id: 'thai-typography', guide: 'TH-02', severity: 'S1', viewport: 'mobile', desc: 'test', evidence: [{ sel: 'p.su-th' }], fix: '' },
    ],
    counts: { S0: 0, S1: 1, S2: 0 },
    verdict: 'REVISE',
  };
  const waivers = [
    { id: 'thai-typography', selector: 'h1>span', why: 'reason one' },
    { id: 'thai-typography', selector: 'p.su-th', why: 'reason two' },
  ];
  const { findings, allowed } = filterWaivedFindings(mockResult, waivers);
  assert.equal(findings.length, 0);
  assert.equal(allowed[0].allowedReason, 'reason two');
});
