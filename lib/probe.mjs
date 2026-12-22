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
  // Element waivers (STYLE.md `rule <id> @ <selector>`). Items carry only a selector
  // string, and those strings are not unique, so a string is marked as waived only
  // while every element that produced it matched: a collision narrows, never widens.
  const waive = (opts && opts.waive) || [];
  const waiveMap = {};
  out.waiveMap = waiveMap;
  const sel = (el) => {
    const s = sel0(el);
    if (waive.length && el && el.matches) {
      const hit = waive.map((w, i) => { try { return w.selector && el.matches(w.selector) ? i : -1; } catch { return -1; } }).filter(i => i >= 0);
      // Two elements can share a string while two waivers of the same rule cover one
      // each; that is still every element covered, so compare by rule, not by waiver.
      const prev = s in waiveMap ? waiveMap[s] : hit;
      const covers = (list, i) => list.some(j => waive[j].id === waive[i].id);
      waiveMap[s] = [...new Set([...prev, ...hit])].filter(i => covers(prev, i) && covers(hit, i));
    }
    return s;
  };
  const sel0 = (el) => {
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
  // `line-height: normal` has no numeric computed value, and scoring it as
  // fs * 1.2 invented a violation for every such element: measured on a live
  // reader, 763 of 1,178 findings were this artefact, on text whose real
  // leading was generous. The used line box is measurable, so measure it —
  // one hidden single-line span per distinct font, cached.
  const normalLeading = new Map();
  const measureNormal = (cs) => {
    const key = [cs.fontFamily, cs.fontSize, cs.fontWeight, cs.fontStyle, cs.fontStretch].join('|');
    if (normalLeading.has(key)) return normalLeading.get(key);
    const probe = document.createElement('span');
    probe.textContent = '\u0E01';
    probe.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;line-height:normal;padding:0;border:0;margin:0;';
    probe.style.fontFamily = cs.fontFamily;
    probe.style.fontSize = cs.fontSize;
    probe.style.fontWeight = cs.fontWeight;
    probe.style.fontStyle = cs.fontStyle;
    probe.style.fontStretch = cs.fontStretch;
    document.body.appendChild(probe);
    const h = probe.getBoundingClientRect().height;
    probe.remove();
    // No measurable box means the font is not available; fall back to the old
    // assumption rather than pretending the element is clean.
    const v = h > 0 ? h : parseFloat(cs.fontSize) * 1.2;
    normalLeading.set(key, v);
    return v;
  };
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walk.nextNode())) {
    const t = n.textContent;
    if (!t || !THAI.test(t)) continue;
    const el = n.parentElement;
    if (!el || !rendered(el) || el.closest('[aria-hidden="true"]')) continue;
    const s = getComputedStyle(el);
    const fs = parseFloat(s.fontSize);
    const lh = s.lineHeight === 'normal' ? measureNormal(s) : (parseFloat(s.lineHeight) || measureNormal(s));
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

// The noThaiFace branch carries its own "was anything measured" guard: the
// collector sets it only when a face was observed, but the rule must not
// depend on that, or a row built elsewhere could fire on an unmeasured node.
const faceFault = (f) => f.fallbacks.length > 0 || f.declaredMissing.length > 0 || (f.noThaiFace && (f.rendered || []).length > 0);

// ── rules. `guide` is the field-guide id; `sev` is the guide's ladder. ─────
export const PROBE_RULES = [
  {
    id: 'occluded-control', field: 'occluded', guide: 'SP-04', sev: 'S0',
    desc: 'A visible interactive control is covered by a fixed or sticky layer at its centre or an inset corner',
    test: d => (d.occluded || []).length > 0,
    evidence: d => d.occluded.slice(0, 5),
    fix: 'RB-02: reserve space for the fixed bar, or give the decoration pointer-events:none',
  },
  {
    id: 'dead-href', field: 'deadLinks', guide: 'SP-13', sev: 'S0',
    desc: 'A link points at "#" or an empty href, so it moves nothing and promises something',
    test: d => (d.deadLinks || []).length > 0,
    evidence: d => d.deadLinks.slice(0, 5),
    fix: 'wire it to a real target or remove it',
  },
  {
    id: 'logo-boxed', field: 'boxedLogos', guide: 'LG-01', sev: 'S1',
    desc: 'A logo sits inside a border, outline, shadow, chip or backing panel',
    test: d => (d.boxedLogos || []).length > 0,
    evidence: d => d.boxedLogos.slice(0, 3),
    fix: 'RB-07: place the logo directly on the page surface and strip the chip',
  },
  {
    id: 'box-unfit', field: 'unfitBoxes', guide: 'MSH-02', sev: 'S3',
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
    id: 'input-zoom', field: 'smallInputs', guide: 'FM-01', sev: 'S1',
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
    id: 'thai-typography', field: 'thaiIssues', guide: 'TH-02', sev: 'S1',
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
    id: 'inner-scroller', field: 'innerScrollers', guide: 'SP-14', sev: 'S1',
    desc: 'An inner scroll container is taller than half the viewport and can capture the wheel',
    test: d => (d.innerScrollers || []).length > 0,
    evidence: d => d.innerScrollers.slice(0, 3),
    fix: 'cap the inner scroller, or make it a deliberate panel with its own affordance',
  },
  {
    id: 'thai-face-fallback', guide: 'TH-05', sev: 'S1',
    // Every offending row, not the first five: the waiver filter needs them all.
    items: d => (d.renderedFonts || []).filter(faceFault),
    desc: 'Thai text renders in a face other than the one its stack led with, or in a face that is neither declared nor a known Thai face, or its stack names faces and none of them can render Thai, so the browser improvised one',
    test: d => (d.renderedFonts || []).some(faceFault),
    evidence: d => (d.renderedFonts || []).filter(faceFault).slice(0, 5),
    fix: 'RB-05: name a Thai-capable face in the stack of any Thai text and load its subset (unicode-range); a face that is declared but never rendered is a silent fallback, and a stack of Latin faces leaves Thai to whatever the system has',
  },
];


// ── rendered font truth (guide §18.9, TH-05) ───────────────────────────────
// The computed font-family is a declaration, not a fact. A page can name IBM Plex
// Sans Thai and render every Thai glyph in a fallback because the subset never
// loaded, or because the face does not cover the glyphs. Only the browser knows
// which face it actually used, and it will only say so over CDP.
//
// §18.9's recipe: DOM.enable, CSS.enable, then CSS.getPlatformFontsForNode on the
// Thai text nodes. This is the one measurement in the guide that cannot be done
// from inside the page.

// TH-05's coverage stack: a Thai face is coverage, not voice. A Thai node
// rendering in one of these is expected; rendering in anything else is a fallback.
export const THAI_FACES = new Set([
  'prompt', 'kanit', 'ibm plex sans thai', 'noto sans thai', 'thonburi',
  'leelawadee ui', 'sarabun', 'thai sarabun new', 'tahoma', 'angsana new',
  'cordia new', 'kinnari', 'loma', 'norasi', 'purisa', 'sawasdee', 'tlwg typewriter',
  'tlwg typist', 'tlwg mono', 'tlwg typewriter', 'garuda', 'kinnari', 'umpush',
  'waree', 'laksaman', 'noto serif thai', 'noto sans thai ui',
]);

// A generic keyword is a wildcard: the browser may resolve it to any system face
// and that is the declared intent, not a fallback. Without this, every page whose
// stack ends in `sans-serif` would be reported.
const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'math', 'emoji', 'fangsong', 'inherit', 'initial', 'unset', 'revert']);

// Trim before stripping quotes: a stack cell is usually ` "IBM Plex Sans Thai"`,
// and stripping quotes first leaves the quote attached to the name.
const normFace = (s) => String(s || '').trim().replace(/^["']+|["']+$/g, '').trim().toLowerCase();

// Decide what the rendered faces say about the declared stack. Pure, so it can be
// unit-tested on synthetic data without depending on which fonts the machine has.
//
// Two distinct signals, because they are not the same failure:
//   declaredMissing — not one face the stack named rendered a glyph. The page
//                 declared a voice and got a different one. This is the guide's
//                 "computed stack != rendered face".
//   fallbacks   — the browser used a face that is neither in the stack nor a known
//                 Thai face, with no generic to authorise the choice. That is the
//                 tofu risk.
//
// A known Thai face is coverage, not voice (TH-05), so rendering in one is never
// itself a fallback — but it does not excuse a lead face that never rendered.
export function fontFallbacks(declaredStack, renderedFamilies) {
  const declared = String(declaredStack || '').split(',').map(normFace).filter(Boolean);
  const hasGeneric = declared.some((d) => GENERIC.has(d));
  const named = declared.filter((d) => !GENERIC.has(d));
  const rendered = (renderedFamilies || []).map(normFace).filter(Boolean);

  // A generic keyword is the author granting the browser permission to substitute.
  // Where that permission exists, a named face that did not load is the fallback
  // chain doing its job — not a finding. The rule therefore fires only where the
  // author gave the browser no choice, which is the case that actually breaks:
  // a stack with no generic, so whatever the browser picked is unaccounted for.
  if (hasGeneric) return { fallbacks: [], declaredMissing: [] };

  const fallbacks = rendered.filter((f) => !named.includes(f) && !THAI_FACES.has(f));

  // A font stack is a chain: rendering in ANY face it named is the stack working
  // as designed. The finding is falling off the named chain entirely.
  const declaredMissing = named.length && rendered.length && !named.some((n) => rendered.includes(n)) ? named : [];

  return { fallbacks, declaredMissing };
}

// Every row reaching renderedThaiFonts contains Thai text, and that text needs a
// face that can draw it. Two ways to get that wrong, and only one is a finding:
//
//   the stack names nothing (`sans-serif`) — the author delegated the choice
//     wholesale, so whatever the browser resolves is the declared intent. This is
//     why a generic-only stack is clean, and it must stay clean.
//
//   the stack names faces, none of which can render Thai — the author made a
//     choice and it was the wrong one for this text. The browser then improvises,
//     and a generic keyword at the end of the stack does not make that a decision:
//     the permission to substitute was granted for the faces the stack names.
//
// Measured on a live reader: a label on the Latin mono chain rendered Thai in
// Ayuthaya, a system face, while every other Thai block on the page used the face
// the product declares. fontFallbacks reported nothing, because the chain ends in
// `monospace` and the generic keyword excused the substitution.
//
// THAI_FACES is a known list, so a stack naming a Thai face the instrument does
// not know is reported too. That is a false positive with a fix: add the face to
// THAI_FACES, or waive the element in STYLE.md.
export function thaiFaceOmission(declaredStack) {
  const declared = String(declaredStack || '').split(',').map(normFace).filter(Boolean);
  const named = declared.filter((d) => !GENERIC.has(d));
  return named.length > 0 && !named.some((d) => THAI_FACES.has(d));
}

// Collect the faces the browser actually used for visible Thai text.
// Returns [{ sel, text, declared, rendered: [familyName], fallbacks, declaredMissing, noThaiFace }].
//
// Sampling is by distinct declared stack, not by document order. Taking the
// first N Thai nodes answers "what does the top of this page use", which is not
// the question TH-05 asks — a stack-level fault anywhere in the document is the
// same fault. Measured on a live reader: the first 40 nodes never reached the
// reading flow, so a label sitting on a Latin-only stack was never measured at
// all, and the lane reported the page clean.
//
// The page is walked once and returns up to `perStack` candidates for each
// distinct stack, so the payload stays small however many Thai nodes there are.
// Which of them to measure is decided here, with the shipped predicate, and the
// first candidate of every stack that names no Thai face is ranked ahead of the
// second candidate of any stack that does.
export async function renderedThaiFonts(page, { maxNodes = 40, perStack = 3, perStackOffender = 12, perSelector = 2, collectPerStack = 60, waive = [] } = {}) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    // Without a document in the agent's node map, DOM.requestNode answers 0 for
    // every element and the whole measurement silently returns nothing.
    await cdp.send('DOM.getDocument', { depth: -1 });

    // One walk, shared by both evaluates, so the two passes see the same DOM in
    // the same order and the candidate indices line up.
    const WALK = `
        const TH = /[\\u0E00-\\u0E7F]/;
        const shown = (el) => { let p = el; while (p && p.nodeType === 1) { const cs = getComputedStyle(p); if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse' || parseFloat(cs.opacity) === 0) return false; p = p.parentElement; } const r = el.getBoundingClientRect(); return r.width >= 1 && r.height >= 1; };
        const sel = (el) => { let s = el.tagName.toLowerCase(); if (el.id) return s + '#' + el.id; if (typeof el.className === 'string' && el.className.trim()) return s + '.' + el.className.trim().split(/\\s+/).slice(0, 3).join('.'); return s; };
        // Walk text nodes and take the element that actually holds the text, so
        // the declared stack read is the one that governs those glyphs. A fixed
        // element list cannot do this: text inside an element the list does not
        // name is either missed outright or attributed to an ancestor whose
        // stack is a different one. Measured on a live reader, a pause label
        // inside <summary> was invisible to the lane for exactly that reason.
        const seen = new Set();
        const candidates = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const raw = n.nodeValue || '';
          if (!TH.test(raw)) continue;
          const el = n.parentElement;
          if (!el || seen.has(el)) continue;
          const t = raw.trim();
          if (!t || !shown(el)) continue;
          seen.add(el);
          candidates.push({ el, sel: sel(el), text: t.slice(0, 24), declared: getComputedStyle(el).fontFamily });
        }`;

    const meta = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {${WALK}
        const waive = ${JSON.stringify(waive.map((w) => w.selector || null))};
        const waivedBy = (el) => waive.map((q, i) => { try { return q && el.matches(q) ? i : -1; } catch { return -1; } }).filter((i) => i >= 0);
        const groups = new Map();
        for (let i = 0; i < candidates.length; i++) {
          const c = candidates[i];
          let g = groups.get(c.declared);
          if (!g) { g = { declared: c.declared, rows: [] }; groups.set(c.declared, g); }
          if (g.rows.length < ${collectPerStack}) g.rows.push({ sel: c.sel, text: c.text, idx: i, waived: waivedBy(c.el) });
        }
        return { total: candidates.length, groups: [...groups.values()] };
      })()`,
    });
    const value = meta.result.value || { total: 0, groups: [] };
    const groups = value.groups || [];
    if (!groups.length) return [];

    // Rank by (names no Thai face, then how many rows of the same selector have
    // already been taken, then document order). Ranking by occurrence within
    // the stack alone spent the whole budget on the first few elements of one
    // stack and named only those: measured on a live reader, every offender
    // shared the mono stack, so a pause label further down was never listed.
    // Ranking by selector puts one row of each kind of offending element first.
    const flat = [];
    for (const g of groups) for (const r of g.rows) flat.push({ ...r, declared: g.declared });
    flat.sort((a, b) => a.idx - b.idx);
    const selSeen = new Map();
    for (const r of flat) { r.selOccurrence = selSeen.get(r.sel) || 0; selSeen.set(r.sel, r.selOccurrence + 1); }

    const ranked = flat
      .map((r, i) => ({ r, i, omit: thaiFaceOmission(r.declared) }))
      .sort((a, b) => (Number(b.omit) - Number(a.omit)) || (a.r.selOccurrence - b.r.selOccurrence) || (a.i - b.i));

    const chosenUnsorted = [];
    const perStackUsed = new Map();
    const perSelUsed = new Map();
    for (const x of ranked) {
      if (chosenUnsorted.length >= maxNodes) break;
      const stackCap = x.omit ? perStackOffender : perStack;
      if ((perStackUsed.get(x.r.declared) || 0) >= stackCap) continue;
      if ((perSelUsed.get(x.r.sel) || 0) >= perSelector) continue;
      perStackUsed.set(x.r.declared, (perStackUsed.get(x.r.declared) || 0) + 1);
      perSelUsed.set(x.r.sel, (perSelUsed.get(x.r.sel) || 0) + 1);
      chosenUnsorted.push(x.r);
    }
    if (!chosenUnsorted.length) return [];
    const chosen = chosenUnsorted.sort((a, b) => a.idx - b.idx);
    const want = chosen.map(r => r.idx);

    const els = await cdp.send('Runtime.evaluate', {
      returnByValue: false,
      expression: `(() => {${WALK}
        const want = new Set(${JSON.stringify(want)});
        const out = [];
        for (let i = 0; i < candidates.length; i++) if (want.has(i)) out.push(candidates[i].el);
        return out;
      })()`,
    });
    const arrayId = els.result.objectId;
    if (!arrayId) return [];
    const props = await cdp.send('Runtime.getProperties', { objectId: arrayId, ownProperties: true });

    const out = [];
    for (const p of props.result) {
      if (!/^\d+$/.test(p.name)) continue;
      const row = chosen[Number(p.name)];
      if (!row || !p.value || !p.value.objectId) continue;
      let nodeId;
      try { ({ nodeId } = await cdp.send('DOM.requestNode', { objectId: p.value.objectId })); }
      catch { continue; }
      if (!nodeId) continue;
      let fonts = [];
      try { ({ fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId })); } catch { continue; }
      const rendered = (fonts || []).map((f) => f.familyName).filter(Boolean);
      out.push({
        sel: row.sel,
        waived: row.waived,
        text: row.text,
        declared: row.declared,
        rendered,
        ...fontFallbacks(row.declared, rendered),
        // Only claim the browser improvised when we actually observed a face.
        noThaiFace: rendered.length > 0 && thaiFaceOmission(row.declared),
      });
    }
    return out;
  } finally {
    await cdp.detach().catch(() => {});
  }
}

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
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

async function loadPlaywright() {
  for (const pkg of ['playwright', 'playwright-core']) {
    try { const m = await import(pkg); return m.chromium ? m : (m.default || m); } catch {}
    try {
      const req = createRequire(path.resolve(process.cwd(), 'package.json'));
      const m = req(pkg);
      if (m?.chromium) return m;
    } catch {}
  }
  throw new Error('probe needs Playwright. In this repo run: npm i -D playwright && npx playwright install chromium   (or set CHROME=/path/to/chrome with playwright-core)');
}

// The guide's viewport set (O14). Geometry rules are judged at every one of
// them; the render lane's own set is narrower because it is a style lane.
const VIEWPORTS = [
  ['desktop', 1440, 900, false],
  ['laptop', 1024, 768, false],
  ['tablet', 768, 1024, false],
  ['mobile', 390, 844, true],
  ['narrow', 320, 568, true],
];

// A viewport that never loaded produced no findings, which is not the same as
// producing none. Measured on a live reader: the desktop viewport timed out and
// the lane still said PASS on the other four.
export function probeVerdict(counts, unmeasured = []) {
  if (counts.S0) return 'BLOCK';
  if (counts.S1) return 'REVISE';
  return unmeasured.length ? 'INCOMPLETE' : 'PASS';
}

export async function probeUrl(target, opts = {}) {
  const { chromium } = await loadPlaywright();
  const url = /^https?:|^file:/.test(target) ? target : pathToFileURL(path.resolve(target)).href;
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || undefined,
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const res = { url, viewports: {}, findings: [], net4xx: [], netFailures: [], errors: [], unmeasured: [] };
  try {
    for (const [name, w, h, mobile] of VIEWPORTS) {
      const ctx = await browser.newContext({
        viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: mobile,
        locale: opts.locale || 'th-TH', timezoneId: 'Asia/Bangkok',
        ignoreHTTPSErrors: true,
        userAgent: mobile ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' : undefined,
      });
      if (opts.initStorage && opts.initStorage.length) {
        await ctx.addInitScript((pairs) => {
          for (const [k, v] of pairs) {
            try { localStorage.setItem(k, v); } catch {}
          }
        }, opts.initStorage);
      }
      const page = await ctx.newPage();
      if (opts.blockExternal) {
        // Every other origin, not a list of three: one slow CDN script held a local
        // page back for 6-20s and timed a viewport out.
        const own = new URL(url).host;
        await page.route((u) => /^https?:$/.test(u.protocol) && u.host !== own, (route) => route.abort());
      }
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
        const d = await page.evaluate(probeMetrics, { scrollSweep: true, waive: opts.waive });
        // Rendered font truth cannot be read from inside the page (§18.9). A failure
        // here is recorded as an error, never as a clean result.
        try { d.renderedFonts = await renderedThaiFonts(page, { waive: opts.waive }); }
        catch (e) { d.renderedFonts = null; res.unmeasured.push(`${name}: rendered fonts`); res.errors.push({ viewport: name, message: 'renderedFonts: ' + String(e.message || e).split('\n')[0].slice(0, 160) }); }
        res.viewports[name] = d;
        for (const f of evaluateProbe(d)) res.findings.push({ ...f, viewport: name, width: w, height: h });
      } catch (e) {
        res.unmeasured.push(name);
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
  res.verdict = probeVerdict(counts, res.unmeasured);

  if (opts.out) {
    mkdirSync(opts.out, { recursive: true });
    writeFileSync(path.join(opts.out, 'probe.json'), JSON.stringify(res, null, 2));
  }
  return res;
}
