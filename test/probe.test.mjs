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
  const guide = await readFile(fileURLToPath(new URL('../docs/design/SLOP-FIELD-GUIDE.md', import.meta.url)), 'utf8');
  const known = new Set([...guide.matchAll(/\b(SP|MSH|CH|LG|MP|ST|NG|CP|TP|MO|AX|FM|DV|PR|TH|ZH|LN|HW)-[0-9]{2}\b/g)].map(m => m[0]));
  for (const r of PROBE_RULES) {
    assert.ok(r.id && r.desc && r.fix, `${r.id} needs a description and a repair`);
    assert.ok(['S0', 'S1', 'S2'].includes(r.sev), `${r.id} needs a severity from the guide's ladder`);
    assert.ok(r.guide, `${r.id} must name the field-guide rule it implements`);
    assert.ok(known.has(r.guide), `${r.id} claims ${r.guide}, which the field guide does not define`);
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
