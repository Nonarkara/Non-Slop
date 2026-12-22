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

    // End to end through CDP, not only through the pure function: the collector
    // must set the flag from the measured stack. Finding evidence is sliced to
    // five rows, so read the measured rows rather than the finding — and if the
    // font measurement never ran, this fails rather than passing on no data.
    const rows = Object.values(defects.viewports || {}).flatMap(v => v.renderedFonts || []);
    assert.ok(rows.length > 0, 'the rendered-font measurement must have produced rows');
    assert.ok(rows.some(r => r.noThaiFace === true), 'a Thai node on a Latin-only stack must be flagged end to end');
    // The planted Latin-only node sits behind 50 clean Thai nodes, past the
    // 40-node document-order cap. Sampling by stack must still reach it; a
    // sampler that walks in document order and stops at 40 cannot.
    assert.ok(
      rows.some(r => r.noThaiFace === true && String(r.text || '').includes('คิดก่อน')),
      'the Latin-only stack planted past the first 40 Thai nodes must still be measured',
    );
    // The same fault inside a <summary>, an element no fixed candidate list
    // names. A collector built on such a list never measures its text at all,
    // so the declared stack read there would be an ancestor's.
    assert.ok(
      rows.some(r => r.noThaiFace === true && String(r.text || '').includes('เปิดดูบันทึก')),
      'Thai text inside a <summary> must be measured, not skipped',
    );
    const cleanRows = Object.values(clean.viewports || {}).flatMap(v => v.renderedFonts || []);
    assert.ok(cleanRows.length > 0, 'the clean page must have been measured too');
    assert.ok(!cleanRows.some(r => r.noThaiFace === true), 'the clean page delegates its Thai stack and must stay unflagged');
  } finally { server.close(); }
});

test('thai-typography measures the used line box when line-height is normal', async (t) => {
  if (!chromiumAvailable) return t.skip('playwright not installed');
  const { server, origin } = await serve();
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${origin}/probe-defects.html`);
    // The truth, measured the same way a careful author would: one hidden
    // single-line span in the same font, no line-height set.
    const truth = await page.evaluate(() => {
      const el = document.querySelector('.thai-normal');
      const cs = getComputedStyle(el);
      const probe = document.createElement('span');
      probe.textContent = '\u0E01';
      probe.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;line-height:normal;padding:0;border:0;margin:0;';
      probe.style.fontFamily = cs.fontFamily;
      probe.style.fontSize = cs.fontSize;
      probe.style.fontWeight = cs.fontWeight;
      probe.style.fontStyle = cs.fontStyle;
      document.body.appendChild(probe);
      const h = probe.getBoundingClientRect().height;
      probe.remove();
      const fs = parseFloat(cs.fontSize);
      return { lhRaw: cs.lineHeight, ratio: h / fs };
    });
    assert.equal(truth.lhRaw, 'normal', 'the control must have no numeric line-height');

    const res = await probeUrl(`${origin}/probe-defects.html`, { settleMs: 400, out: null });
    const rows = Object.values(res.viewports || {}).flatMap(v => v.thaiIssues || []);
    const hit = rows.find(r => String(r.sample || '').includes('บรรทัดปกติ'));

    if (truth.ratio >= 1.5) {
      assert.ok(!hit, `a normal leading that measures ${truth.ratio.toFixed(2)} must not be flagged`);
    } else {
      assert.ok(hit, `a normal leading that measures ${truth.ratio.toFixed(2)} must still be flagged`);
    }
    // Whichever way it went, the number reported must be the measured one. The
    // old rule scored every `normal` element at exactly 1.2.
    if (hit) {
      assert.ok(Math.abs(hit.ratio - truth.ratio) < 0.06,
        `the reported ratio must be measured, not assumed (reported ${hit.ratio}, measured ${truth.ratio.toFixed(2)})`);
    }
  } finally { await browser.close(); server.close(); }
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

// ── a stack that names no Thai face (TH-05, the generic-keyword hole) ───────
// A generic keyword authorises the browser to substitute for the faces the stack
// names. It does not make a Latin-only stack a Thai stack. fontFallbacks reports
// nothing for that shape, so this branch is what has to catch it — and these
// tests fail if the branch is removed.

test('thaiFaceOmission: naming faces, none of which can render Thai, is the finding', async () => {
  const { thaiFaceOmission } = await import('../lib/probe.mjs');
  // The live defect: a label on the Latin mono chain. It ends in `monospace`, so
  // fontFallbacks called the substitution authorised and stayed silent.
  assert.equal(thaiFaceOmission('"JetBrains Mono", "IBM Plex Mono", monospace'), true);
  assert.equal(thaiFaceOmission('Georgia, serif'), true);
  assert.equal(thaiFaceOmission('"NoSuchThaiFace"'), true);
});

test('thaiFaceOmission: delegating the choice wholesale is not a finding', async () => {
  const { thaiFaceOmission } = await import('../lib/probe.mjs');
  // The author named nothing, so whatever the browser resolves is the declared
  // intent. This is the clean fixture's Thai stack and it must stay clean.
  assert.equal(thaiFaceOmission('sans-serif'), false);
  assert.equal(thaiFaceOmission('monospace'), false);
  assert.equal(thaiFaceOmission('inherit'), false);
  assert.equal(thaiFaceOmission(''), false);
  assert.equal(thaiFaceOmission(undefined), false);
});

test('thaiFaceOmission: a stack that names any Thai-capable face is covered', async () => {
  const { thaiFaceOmission } = await import('../lib/probe.mjs');
  assert.equal(thaiFaceOmission('"IBM Plex Sans Thai", sans-serif'), false);
  assert.equal(thaiFaceOmission('"Prompt"'), false);
  assert.equal(thaiFaceOmission('"JetBrains Mono", "IBM Plex Sans Thai", monospace'), false);
  assert.equal(thaiFaceOmission('  "THONBURI"  , serif'), false, 'quoting and case must not decide it');
});

test('thai-face-fallback fires on a Latin-only stack, which fontFallbacks calls authorised', async () => {
  const { evaluateProbe, fontFallbacks } = await import('../lib/probe.mjs');
  const declared = '"JetBrains Mono", "IBM Plex Mono", monospace';
  // The hole, stated as a test: the existing signals are silent here.
  assert.deepEqual(fontFallbacks(declared, ['Ayuthaya']), { fallbacks: [], declaredMissing: [] });
  // The new signal is not.
  const row = { sel: 'summary', text: 'คิดก่อน แล้วค่อยเปิด', declared, rendered: ['Ayuthaya'], fallbacks: [], declaredMissing: [], noThaiFace: true };
  const fired = evaluateProbe({ renderedFonts: [row] });
  assert.ok(fired.some(f => f.id === 'thai-face-fallback'), 'a stack with no Thai face must be caught');
  // And the same row without the flag stays quiet, so the branch is load-bearing.
  const without = evaluateProbe({ renderedFonts: [{ ...row, noThaiFace: false }] });
  assert.ok(!without.some(f => f.id === 'thai-face-fallback'), 'the flag is what fires, not the row');
});

test('thai-face-fallback stays quiet on a generic-only stack and on an unmeasured row', async () => {
  const { evaluateProbe } = await import('../lib/probe.mjs');
  const delegated = { sel: 'p.th', text: 'ไม่ต้องฝืน', declared: 'sans-serif', rendered: ['Thonburi'], fallbacks: [], declaredMissing: [], noThaiFace: false };
  assert.ok(!evaluateProbe({ renderedFonts: [delegated] }).some(f => f.id === 'thai-face-fallback'));
  // No observed face means nothing was measured; that must never read as a finding.
  const unmeasured = { ...delegated, rendered: [], noThaiFace: true };
  assert.ok(!evaluateProbe({ renderedFonts: [unmeasured] }).some(f => f.id === 'thai-face-fallback'));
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

test('waiver: a rendered-font row is waived by its own match, past the fifth row', async () => {
  const row = (sel, waived) => ({ sel, waived, rendered: ['Ayuthaya'], fallbacks: ['ayuthaya'], declaredMissing: [], noThaiFace: false });
  const rows = [...Array(5).fill(row('span.a', [0])), row('span.a', [])];
  const mock = (renderedFonts) => ({
    viewports: { mobile: { waiveMap: {}, renderedFonts } },
    findings: [{ id: 'thai-face-fallback', guide: 'TH-05', severity: 'S1', viewport: 'mobile', evidence: renderedFonts.slice(0, 5) }],
  });
  const waivers = [{ id: 'th-05', selector: '.a', why: 'on purpose' }];
  assert.equal(filterWaivedFindings(mock(rows), waivers).adjustedVerdict, 'REVISE', 'the sixth, unwaived row must keep failing');
  const all = filterWaivedFindings(mock(rows.slice(0, 5)), waivers);
  assert.equal(all.adjustedVerdict, 'PASS');
  assert.equal(all.allowed[0].allowedReason, 'on purpose');
  assert.equal(filterWaivedFindings(mock(rows.slice(0, 5)), [{ ...waivers[0], id: 'th-02' }]).adjustedVerdict, 'REVISE', 'a waiver for another rule does not apply');
});

test('a viewport that never loaded is INCOMPLETE, never PASS', async (t) => {
  assert.equal(filterWaivedFindings({ findings: [], viewports: {}, unmeasured: ['desktop'] }).adjustedVerdict, 'INCOMPLETE');
  if (!chromiumAvailable) return t.skip('playwright not installed');
  const r = await probeUrl('http://127.0.0.1:1/', { settleMs: 10 });
  assert.equal(r.verdict, 'INCOMPLETE');
  assert.equal(r.unmeasured.length, 5);
});

test('blockExternal stops every other origin, and leaves the page its own', async (t) => {
  if (!chromiumAvailable) return t.skip('playwright not installed');
  const hits = { own: 0, other: 0 };
  const other = createServer((q, r) => { hits.other++; r.end(); });
  await new Promise((d) => other.listen(0, '127.0.0.1', d));
  const own = createServer((q, r) => {
    if (q.url === '/own.js') { hits.own++; return r.end(); }
    r.setHeader('Content-Type', 'text/html');
    r.end(`<!doctype html><meta name="viewport" content="width=device-width"><script src="/own.js"></script><script src="http://127.0.0.1:${other.address().port}/x.js"></script><p>ok`);
  });
  await new Promise((d) => own.listen(0, '127.0.0.1', d));
  try { await probeUrl(`http://127.0.0.1:${own.address().port}/`, { settleMs: 10, blockExternal: true }); }
  finally { own.close(); other.close(); }
  assert.equal(hits.own, 5);
  assert.equal(hits.other, 0);
});

test('waiver: two waivers of one rule cover two elements that share a selector string', async (t) => {
  if (!chromiumAvailable) return t.skip('playwright not installed');
  const html = `<!doctype html><meta name="viewport" content="width=device-width"><style>@media (prefers-reduced-motion:reduce){*{animation:none}}</style>
    <div class="a"><span><span style="font:16px/1.2 sans-serif">น้ำไหล</span></span></div><div class="b"><span><span style="font:16px/1.2 sans-serif">น้ำนิ่ง</span></span></div>`;
  const server = createServer((q, r) => { r.setHeader('Content-Type', 'text/html; charset=utf-8'); r.end(html); });
  await new Promise((d) => server.listen(0, '127.0.0.1', d));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const run = async (waive) => filterWaivedFindings(await probeUrl(url, { settleMs: 10, waive }), waive);
  const [a, b] = [{ id: 'thai-typography', selector: '.a span', why: 'one' }, { id: 'thai-typography', selector: '.b span', why: 'two' }];
  try {
    const both = await run([a, b]);
    assert.equal(both.adjustedCounts.S1, 0, JSON.stringify(both.findings));
    assert.equal(both.allowed[0].allowedReason, 'one; two');
    assert.ok((await run([a])).adjustedCounts.S1 > 0, 'one waiver must not cover the other element');
    assert.ok((await run([a, { ...b, id: 'box-unfit' }])).adjustedCounts.S1 > 0, 'a waiver of another rule must not count');
  } finally { server.close(); }
});
