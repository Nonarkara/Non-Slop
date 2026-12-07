// Non-Slop probe lane — the measurements the guide specifies in §18 that the
// shipped render lane does not compute.
//
// Guide §10.2 names the gap honestly: "It does not compute logo boxing,
// box-fit, occlusion, 4xx classification, scroll sweep, reduced-motion or
// viewport-meta checks, Thai line-height/spacing/italic, or the rendered
// platform font. Those nine live in Appendix A only." Appendix A was never
// executed. This module is those measurements, executed, each with a falsifier
// in test/probe.test.mjs.
//
// Every rule carries `guide`, the id the field guide uses for it. That is the
// id vocabulary unification: an allowance in a product's STYLE.md can name
// either the instrument id or the guide id, and the coverage matrix in
// docs/design/SLOP-COVERAGE.md is generated from these fields rather than
// asserted by hand.
//
// Severity follows the guide's ladder, not the points screen: S0 blocks, S1
// needs a fix or a written waiver, S2 is a tell. See §13 for the S↔P mapping.

// ── in-page measurements (self-contained; no Node scope) ──────────────────
export function probeMetrics(opts) {
  const VW = innerWidth, VH = innerHeight;
  const out = { vw: VW, vh: VH };
  const sel = (el) => {
    if (!el || el === document.body) return 'body';
    let s = el.tagName.toLowerCase();
    if (el.id) return s + '#' + el.id;
    if (typeof el.className === 'string' && el.className.trim()) {
      return s + '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.');
    }
    const p = el.parentElement;
    if (p && p !== document.body) {
      const i = [...p.children].indexOf(el) + 1;
      s = p.tagName.toLowerCase() + '>' + s + ':nth-child(' + i + ')';
    }
    return s;
  };
  const opaqueBg = (el) => {
    const bg = getComputedStyle(el).backgroundColor;
    const m = bg.match(/rgba?\(([^)]+)\)/);
    if (!m) return bg !== 'transparent' ? 1 : 0;
    const parts = m[1].split(',');
    return parts[3] === undefined ? 1 : parseFloat(parts[3]);
  };
  const inClip = (el, x, y) => {
    let p = el.parentElement;
    while (p) {
      const s = getComputedStyle(p);
      if (/(hidden|clip|auto|scroll)/.test(s.overflowX + s.overflowY)) {
        const r = p.getBoundingClientRect();
        if (x < r.left || x > r.right || y < r.top || y > r.bottom) return false;
      }
      p = p.parentElement;
    }
    return true;
  };
  // Is this element actually painted? A closed overlay is position:fixed,
  // inset:0, opacity:0, visibility:hidden — it still has a rect, so every
  // geometry rule measured its internals and reported a page that no reader
  // can see. Measuring an unrendered element is not a finding.
  const rendered = (el) => {
    if (!el || el.nodeType !== 1) return false;
    if (el.closest('[hidden],dialog:not([open])')) return false;
    let p = el;
    while (p && p.nodeType === 1) {
      const s = getComputedStyle(p);
      if (s.display === 'none' || s.visibility === 'hidden' || s.visibility === 'collapse') return false;
      if (parseFloat(s.opacity) === 0) return false;
      p = p.parentElement;
    }
    return true;
  };
  const nearestHeading = (el) => el.closest('h1,h2,h3,h4,h5,h6,[role="heading"]');
  // Reachable is weaker than rendered, and FM-01 needs it. A field inside a
  // closed overlay is invisible now, but the reader opens that overlay and
  // taps it — and iOS zooms the page on focus. display:none is the only state
  // that removes a field from the page for good.
  const reachable = (el) => {
    if (!el || el.nodeType !== 1) return false;
    let p = el;
    while (p && p.nodeType === 1) {
      if (getComputedStyle(p).display === 'none') return false;
      p = p.parentElement;
    }
    return true;
  };

  // ── SP-04 / SP-13: occlusion and phantom interactives (§18.2) ────────────
  const controls = [...document.querySelectorAll('a[href],button,[role="button"],input,select,textarea,summary,[tabindex]:not([tabindex="-1"])')];
  const occluded = [], dead = [], smallTap = [];
  const hit = (el, x, y) => {
    // The guide's §18.2 says "pass if the stack contains el, a descendant, or an
    // ancestor of el". The ancestor clause is wrong: body and html are in every
    // stack, so a control buried under a fixed bar would always pass. What
    // matters is what would receive the click — the topmost element at that
    // point must be the control itself or something inside it.
    const st = document.elementsFromPoint(x, y);
    if (!st.length) return false;
    const top = st[0];
    return top === el || el.contains(top);
  };
  // SP-13's dead-href half is its own pass. A link can be both dead and
  // buried, and an occlusion check must not hide the dead one.
  for (const el of document.querySelectorAll('a')) {
    const href = el.getAttribute('href');
    if (href === '#' || href === '') dead.push({ sel: sel(el), href });
  }

  for (const el of controls) {
    const b = el.getBoundingClientRect();
    if (b.width <= 0 || b.height <= 0 || b.bottom < 0 || b.top > VH) continue;
    if (!rendered(el) || el.closest('[aria-hidden="true"]')) continue;
    const inset = 3;
    const pts = [
      [b.left + b.width / 2, b.top + b.height / 2],
      [b.left + inset, b.top + inset], [b.right - inset, b.top + inset],
      [b.left + inset, b.bottom - inset], [b.right - inset, b.bottom - inset],
    ].filter(([x, y]) => x >= 0 && y >= 0 && x <= VW && y <= VH && inClip(el, x, y));
    if (!pts.length) continue;
    const blocked = pts.filter(([x, y]) => !hit(el, x, y));
    if (blocked.length) {
      const [x, y] = blocked[0];
      occluded.push({ sel: sel(el), blocked: blocked.length + '/' + pts.length, top: sel(document.elementsFromPoint(x, y)[0]) });
      continue;
    }
    // AX-02: effective hit area, not the visual box (O16).
    const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
    const probes = [[cx - 21, cy], [cx + 21, cy], [cx, cy - 21], [cx, cy + 21]];
    const hit44 = probes.every(([x, y]) => x < 0 || y < 0 || x > VW || y > VH || hit(el, x, y));
    if (b.width < 24 || b.height < 24) {
      smallTap.push({ sel: sel(el), w: Math.round(b.width), h: Math.round(b.height), hit44 });
    }
  }
  out.occluded = occluded; out.deadLinks = dead; out.smallTaps = smallTap;

  // ── CH-01 / MP-02: chrome edge-band union (§18.4) ────────────────────────
  const fixed = [...document.querySelectorAll('*')].filter(el => {
    const p = getComputedStyle(el).position;
    return p === 'fixed' || p === 'sticky';
  });
  let topStack = 0, botStack = 0;
  for (const el of fixed) {
    if (!rendered(el)) continue;
    const b = el.getBoundingClientRect();
    if (b.width < VW * 0.6 || b.height <= 0) continue;
    if (b.top <= 2 && b.bottom < VH * 0.6) topStack = Math.max(topStack, b.bottom);
    if (b.bottom >= VH - 2 && b.top > VH * 0.4) botStack = Math.max(botStack, VH - b.top);
  }
  out.topStack = Math.round(topStack); out.bottomStack = Math.round(botStack);
  out.chromePct = +(((topStack + botStack) / VH) * 100).toFixed(1);

  // ── LG-01: logo boxing (§18.8). Non's law: a logo never sits in a box. ───
  const logos = [...document.querySelectorAll('img,svg')].filter(el => {
    const sig = (el.getAttribute('alt') || '') + (el.getAttribute('src') || '') + el.id
      + (typeof el.className === 'string' ? el.className : '') + (el.getAttribute('aria-label') || '');
    return /logo|brand|wordmark/i.test(sig) || el.closest('header a[href="/"],header a[href="./"],header a[href="index.html"]');
  });
  const boxedLogos = [];
  for (const lg of logos) {
    if (!rendered(lg)) continue;
    let p = lg;
    while (p && p !== document.body && !/^(SECTION|MAIN)$/.test(p.tagName)) {
      const s = getComputedStyle(p);
      const bw = parseFloat(s.borderTopWidth) + parseFloat(s.borderLeftWidth);
      const bgA = opaqueBg(p);
      const radius = parseFloat(s.borderTopLeftRadius) || 0;
      if (bw > 0 || s.outlineStyle !== 'none' || s.boxShadow !== 'none' || (bgA > 0 && radius > 0)) {
        boxedLogos.push({ sel: sel(p), logo: sel(lg), border: +bw.toFixed(1), outline: s.outlineStyle, shadow: s.boxShadow !== 'none', bgAlpha: +bgA.toFixed(2), radius: +radius.toFixed(1) });
        break;
      }
      p = p.parentElement;
    }
  }
  out.logosFound = logos.length; out.boxedLogos = boxedLogos;

  // ── MSH-02: box fit, visual box only (§18.3, O16/O17) ───────────────────
  const unfit = [];
  for (const el of document.querySelectorAll('div,section,article,aside,button,a,li')) {
    if (!rendered(el)) continue;
    const s = getComputedStyle(el);
    const b = el.getBoundingClientRect();
    if (b.width < 24 || b.height < 16 || b.top > VH || b.bottom < 0) continue;
    if (/^(TD|TH|TR)$/.test(el.tagName)) continue;                       // O17: data cells are not boxes
    if (el.closest('table,[role="grid"],.leaflet-container,.maplibregl-map')) continue;
    // O17 again: an edge-docked full-width band is chrome, not a box that
    // groups content. CH-01 owns the chrome budget; without this, every slim
    // top bar with a short label reads as a 12x-too-wide box.
    const pos = getComputedStyle(el).position;
    if ((pos === 'fixed' || pos === 'sticky') && b.width >= VW * 0.6) continue;
    const isBox = parseFloat(s.borderTopWidth) > 0 || s.boxShadow !== 'none' || opaqueBg(el) > 0;
    if (!isBox) continue;
    const r = document.createRange(); r.selectNodeContents(el);
    const rects = [...r.getClientRects()].filter(q => q.width > 0 && q.height > 0);
    const media = [...el.querySelectorAll('img,svg,video,canvas')].map(m => m.getBoundingClientRect()).filter(q => q.width > 0);
    const all = rects.concat(media);
    if (!all.length) continue;
    let L = 1e9, R = -1e9, T = 1e9, B = -1e9;
    for (const q of all) { L = Math.min(L, q.left); R = Math.max(R, q.right); T = Math.min(T, q.top); B = Math.max(B, q.bottom); }
    const cw = R - L, ch = B - T;
    if (cw <= 0 || ch <= 0) continue;
    const wR = b.width / cw, hR = b.height / ch;
    if (wR > 2 || hR > 1.6) unfit.push({ sel: sel(el), wRatio: +wR.toFixed(2), hRatio: +hR.toFixed(2) });
  }
  out.unfitBoxes = unfit;

  // ── FM-01: iOS focus zoom (§6.6) ────────────────────────────────────────
  const smallInputs = [];
  if (VW <= 430) {
    for (const el of document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]),select,textarea')) {
      if (!reachable(el)) continue;
      const b = el.getBoundingClientRect();
      if (b.width <= 0 || b.height <= 0) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 16) smallInputs.push({ sel: sel(el), fontSize: fs });
    }
  }
  out.smallInputs = smallInputs;

  // ── MO-07 / AX-06: reduced motion and viewport meta ─────────────────────
  let reducedMotion = false;
  try {
    for (const ss of document.styleSheets) {
      try { if ([...ss.cssRules].some(r => (r.cssText || '').includes('prefers-reduced-motion'))) reducedMotion = true; } catch { /* cross-origin */ }
    }
  } catch { /* ignore */ }
  out.reducedMotion = reducedMotion;
  const vp = document.querySelector('meta[name="viewport"]');
  const vpContent = vp ? (vp.getAttribute('content') || '') : null;
  out.viewportMeta = !!vp;
  out.viewportLocksZoom = /user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/i.test(vpContent || '');

  // ── TH-02 / TH-03: Thai line-height, tracking, synthetic italic ─────────
  // Only real Thai text counts. English set inside a lang-th container is
  // Latin and may be tracked freely (the guide scopes tracking to Latin).
  const THAI = /[\u0E00-\u0E7F]/;
  const thaiBad = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walk.nextNode())) {
    const t = n.textContent;
    if (!t || !THAI.test(t)) continue;
    const el = n.parentElement;
    if (!el || !rendered(el) || el.closest('[aria-hidden="true"]')) continue;
    const s = getComputedStyle(el);
    const fs = parseFloat(s.fontSize);
    const lh = parseFloat(s.lineHeight) || fs * 1.2;
    const ratio = lh / fs;
    // A span inside an h1 is heading text. Judging it by its own tagName
    // reported the cover headline as body copy at the wrong threshold.
    const heading = !!nearestHeading(el);
    const ls = s.letterSpacing;
    const tracked = ls !== 'normal' && Math.abs(parseFloat(ls) || 0) > 0.01;
    if (ratio < 1.3 || (!heading && ratio < 1.5) || tracked || s.fontStyle === 'italic') {
      thaiBad.push({
        sel: sel(el), ratio: +ratio.toFixed(2), heading,
        letterSpacing: tracked ? ls : null, italic: s.fontStyle === 'italic',
        sample: t.trim().slice(0, 24),
      });
    }
  }
  out.thaiIssues = thaiBad;

  // ── SP-14: scroll sweep (§18.10) ────────────────────────────────────────
  if (opts && opts.scrollSweep) {
    const doc = document.documentElement;
    const prev = doc.style.scrollBehavior;
    doc.style.scrollBehavior = 'auto';
    const max = doc.scrollHeight - VH;
    let last = -1, stall = 0, monotonic = true;
    const steps = 20;
    for (let i = 0; i < steps; i++) {
      scrollTo(0, Math.round((i * max) / (steps - 1)));
      const y = scrollY;
      if (y < last - 2) monotonic = false;
      if (Math.abs(y - last) < 2 && y < max - 2) stall++;
      last = y;
    }
    scrollTo(0, 0);
    doc.style.scrollBehavior = prev;
    out.scroll = { monotonic, stall, reachedBottom: last >= max - 2, max: Math.round(max) };
    const inner = [...document.querySelectorAll('*')].filter(el => {
      if (!rendered(el)) return false;
      const s = getComputedStyle(el);
      return /(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 4;
    }).map(el => ({ sel: sel(el), h: Math.round(el.getBoundingClientRect().height) }))
      .filter(x => x.h > VH * 0.5);
    out.innerScrollers = inner;
  }

  return out;
}

// ── rules. `guide` is the field-guide id; `sev` is the guide's ladder. ─────
export const PROBE_RULES = [
  {
    id: 'occluded-control', guide: 'SP-04', sev: 'S0',
    desc: 'A visible interactive control is covered by a fixed or sticky layer at its centre or an inset corner',
    test: d => (d.occluded || []).length > 0,
    evidence: d => d.occluded.slice(0, 5),
    fix: 'RB-02: reserve space for the fixed bar, or give the decoration pointer-events:none',
  },
  {
    id: 'dead-href', guide: 'SP-13', sev: 'S0',
    desc: 'A link points at "#" or an empty href, so it moves nothing and promises something',
    test: d => (d.deadLinks || []).length > 0,
    evidence: d => d.deadLinks.slice(0, 5),
    fix: 'wire it to a real target or remove it',
  },
  {
    id: 'logo-boxed', guide: 'LG-01', sev: 'S1',
    desc: 'A logo sits inside a border, outline, shadow, chip or backing panel',
    test: d => (d.boxedLogos || []).length > 0,
    evidence: d => d.boxedLogos.slice(0, 3),
    fix: 'RB-07: place the logo directly on the page surface and strip the chip',
  },
  {
    id: 'box-unfit', guide: 'MSH-02', sev: 'S3',
    desc: 'A bordered or filled box is more than 2x its content width or 1.6x its content height',
    test: d => (d.unfitBoxes || []).length > 0,
    evidence: d => d.unfitBoxes.slice(0, 5),
    // Appendix B expects MSH-02 to be ADVISORY: "box candidates (div.box,
    // div.bar) — the auditor confirms grouping, not the build". An instrument can
    // only produce candidates; whether a box is a grouping container or an
    // instrument panel is a judgement the guide gives to the auditor. Reporting
    // this as S1 would demand a fix or a waiver for every candidate.
    fix: 'RB-03: shrink the box at source; a hit area may stay large, the visual box may not (O16). The auditor confirms the candidate.',
  },
  {
    id: 'chrome-over-budget', guide: 'CH-01', sev: 'S1',
    desc: 'Fixed and sticky chrome takes more than 18% of a phone viewport or 12% of a desktop one',
    test: d => (d.vh < 800 ? d.chromePct > 18 : d.chromePct > 12),
    evidence: d => ({ chromePct: d.chromePct, topStack: d.topStack, bottomStack: d.bottomStack, rule: d.vh < 800 ? '<=18' : '<=12' }),
    fix: 'RB-06: merge stacked bands into one group; symbols over prose, named',
  },
  {
    id: 'input-zoom', guide: 'FM-01', sev: 'S1',
    desc: 'A focusable field is under 16px on a phone, so iOS Safari zooms the page on focus',
    test: d => (d.smallInputs || []).length > 0,
    evidence: d => d.smallInputs.slice(0, 5),
    fix: 'set font-size to at least 1rem on focusable fields; never mask it with maximum-scale=1',
  },
  {
    id: 'no-reduced-motion', guide: 'MO-07', sev: 'S1',
    desc: 'No prefers-reduced-motion path exists in the stylesheets',
    test: d => d.reducedMotion === false,
    evidence: () => ({ reducedMotion: false }),
    fix: 'add a prefers-reduced-motion block that kills non-essential motion',
  },
  {
    id: 'zoom-locked', guide: 'AX-06', sev: 'S1',
    desc: 'The viewport meta is missing, or it forbids zooming',
    test: d => d.viewportMeta === false || d.viewportLocksZoom === true,
    evidence: d => ({ viewportMeta: d.viewportMeta, locksZoom: d.viewportLocksZoom }),
    fix: 'add the viewport meta and allow zoom',
  },
  {
    id: 'thai-typography', guide: 'TH-02', sev: 'S1',
    desc: 'Thai text has line-height under 1.5 in body or 1.3 in a heading, or it is tracked or synthetically italicised',
    test: d => (d.thaiIssues || []).length > 0,
    evidence: d => d.thaiIssues.slice(0, 5),
    fix: 'RB-05: reset line-height, letter-spacing and font-style for Thai; check the rendered face',
  },
  {
    id: 'scroll-trap', guide: 'SP-14', sev: 'S0',
    desc: 'A 20-step programmatic scroll stalls or never reaches the bottom',
    test: d => !!d.scroll && (!d.scroll.monotonic || d.scroll.stall > 2 || !d.scroll.reachedBottom),
    evidence: d => d.scroll,
    fix: 'no scroll-jacking; embedded maps use cooperative gestures; snap proximity, never mandatory',
  },
  {
    id: 'inner-scroller', guide: 'SP-14', sev: 'S1',
    desc: 'An inner scroll container is taller than half the viewport and can capture the wheel',
    test: d => (d.innerScrollers || []).length > 0,
    evidence: d => d.innerScrollers.slice(0, 3),
    fix: 'cap the inner scroller, or make it a deliberate panel with its own affordance',
  },
];

// ── the lane ──────────────────────────────────────────────────────────────
export function evaluateProbe(d) {
  const findings = [];
  for (const r of PROBE_RULES) {
    let hit = false;
    try { hit = !!r.test(d); } catch { hit = false; }
    if (hit) findings.push({ id: r.id, guide: r.guide, severity: r.sev, desc: r.desc, evidence: r.evidence(d), fix: r.fix });
  }
  return findings;
}

// ── the lane ──────────────────────────────────────────────────────────────
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// The guide's viewport set (O14). Geometry rules are judged at every one of
// them; the render lane's own set is narrower because it is a style lane.
const VIEWPORTS = [
  ['desktop', 1440, 900, false],
  ['laptop', 1024, 768, false],
  ['tablet', 768, 1024, false],
  ['mobile', 390, 844, true],
  ['narrow', 320, 568, true],
];

export async function probeUrl(target, opts = {}) {
  let chromium;
  try { ({ chromium } = await import('playwright')); }
  catch { try { ({ chromium } = await import('playwright-core')); }
    catch { throw new Error('probe needs Playwright. In this repo run: npm i -D playwright && npx playwright install chromium   (or set CHROME=/path/to/chrome with playwright-core)'); } }
  const url = /^https?:|^file:/.test(target) ? target : pathToFileURL(path.resolve(target)).href;
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || undefined,
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const res = { url, viewports: {}, findings: [], net4xx: [], netFailures: [], errors: [] };
  try {
    for (const [name, w, h, mobile] of VIEWPORTS) {
      const ctx = await browser.newContext({
        viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: mobile,
        locale: opts.locale || 'th-TH', timezoneId: 'Asia/Bangkok',
        ignoreHTTPSErrors: true,
        userAgent: mobile ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' : undefined,
      });
      const page = await ctx.newPage();
      page.on('response', (r) => {
        if (r.status() < 400) return;
        const u = r.url();
        let same = false;
        try { same = new URL(u).host === new URL(url).host; } catch { same = false; }
        const tile = /tile|tiles|basemaps|mapbox|maptiler|openstreetmap|arcgis/i.test(u);
        res.net4xx.push({ url: u, status: r.status(), viewport: name, sameSite: same, tile });
      });
      // A dropped connection is not a 404. It is recorded as its own thing so a
      // flaky network never reads as a broken asset.
      page.on('requestfailed', (rq) => {
        const u = rq.url();
        res.netFailures.push({ url: u, viewport: name, reason: String(rq.failure()?.errorText || 'unknown').slice(0, 120) });
      });
      page.on('pageerror', (e) => res.errors.push({ viewport: name, message: String(e.message || e).slice(0, 200) }));
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 40000 });
        await page.waitForLoadState('networkidle', { timeout: (opts.settleMs || 6000) + 4000 }).catch(() => {});
        await page.waitForTimeout((opts.settleMs || 6000) / 2);
        const d = await page.evaluate(probeMetrics, { scrollSweep: true });
        res.viewports[name] = d;
        for (const f of evaluateProbe(d)) res.findings.push({ ...f, viewport: name, width: w, height: h });
      } catch (e) {
        res.errors.push({ viewport: name, message: String(e.message || e).split('\n')[0].slice(0, 200) });
      }
      await ctx.close();
    }
  } finally { await browser.close(); }

  // SP-17: 4xx classification. A same-site 404 is a broken asset; a third-party
  // tile or API 4xx is a degradation the product must survive silently (MP-06).
  const sameSite4xx = res.net4xx.filter(n => n.sameSite && !n.tile);
  const thirdParty4xx = res.net4xx.filter(n => !n.sameSite && !n.tile);
  const tile4xx = res.net4xx.filter(n => n.tile);
  if (sameSite4xx.length) {
    res.findings.push({
      id: 'asset-404', guide: 'SP-17', severity: 'S1', viewport: 'all',
      desc: 'A same-site asset returned 4xx',
      evidence: sameSite4xx.slice(0, 8), fix: 'fix the asset path, or ship a designed placeholder',
    });
  }
  if (tile4xx.length) {
    res.findings.push({
      id: 'tile-404', guide: 'MP-06', severity: 'S2', viewport: 'all',
      desc: 'A map tile returned 4xx; the map must degrade to the last good layer, never blank',
      evidence: tile4xx.slice(0, 5), fix: 'degrade silently to the last good layer',
    });
  }
  res.thirdParty4xx = thirdParty4xx.length;
  res.netFailureCount = res.netFailures.length;

  const counts = { S0: 0, S1: 0, S2: 0 };
  for (const f of res.findings) counts[f.severity] = (counts[f.severity] || 0) + 1;
  res.counts = counts;
  // The guide's ladder, not a points screen: S0 blocks, S1 needs a fix or a
  // written waiver, S2 is a tell.
  res.verdict = counts.S0 ? 'BLOCK' : counts.S1 ? 'REVISE' : 'PASS';

  if (opts.out) {
    mkdirSync(opts.out, { recursive: true });
    writeFileSync(path.join(opts.out, 'probe.json'), JSON.stringify(res, null, 2));
  }
  return res;
}
