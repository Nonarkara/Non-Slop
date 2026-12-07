// non-slop-skip-file: scanner code, not UI
// Id vocabulary unification.
//
// Three lanes emit findings under three different vocabularies: the static lane
// (`cream-terracotta`), the render lane (`type-chaos`) and the probe lane
// (`box-unfit`). The field guide is the canon (`MSH-02`). A waiver in a product's
// STYLE.md should be able to name either, and one concept must not carry two ids.
//
// A rule maps to a guide id only when the guide's own text supports it. Where it
// does not, the entry stays null on purpose: an instrument with no guide rule is
// a real gap (the lane invented a tell the canon does not have) and the coverage
// report must show it rather than hide it behind a plausible guess. Ids that have
// no definition row in the guide are never guessed from their family name.

export const STATIC_GUIDE = {
  "default-font": "ST-05",
  "tasteful-font": "ST-05",
  "eyebrow-caps": "NG-01",
  "type-scale": null,
  "purple-gradient": "ST-01",
  "gradient-text": "ST-02",
  "default-purple": "ST-01",
  "neon-glow": "ST-10",
  "cream-terracotta": null,
  "low-contrast": "AX-01",
  "dark-command-centre": "ST-10",
  "glass": "ST-03",
  "shadow-everything": null,
  "rounded-card-kit": "ST-04",
  "radius-soup": "ST-04",
  "pill-clutter": null,
  "accent-border-card": "NG-02",
  "icon-tile": "ST-17",
  "shadcn-untouched": "ST-09",
  "effect-library": null,
  "centered-hero": null,
  "card-grid-3": "NG-06",
  "modal-on-load": null,
  "reduced-motion": "MO-07",
  "bounce-easing": null,
  "fade-up-everything": "MO-01",
  "count-up": "MO-05",
  "emoji-icons": "ST-07",
  "sparkle-ai": null,
  "hype-copy": "CP-02",
  "generic-promise": "CP-06",
  "agentless-passive": null,
  "zombie-noun": null,
  "fake-proof": "ST-13",
  "generic-cta": "CP-07",
  "placeholder-content": "CP-05",
  "ai-visual": "ST-14",
  "generator-signature": null,
  "img-alt": null,
  "unnamed-button": "AX-05",
  "focus-removed": "AX-03",
  "html-lang": "AX-07",
  "viewport": "AX-06",
  "lang-th": "TH-01",
  "lang-zh": null,
  "font-not-loaded": null,
  "heavy-image": null,
  "memorised-gradient": "ST-01",
  "grid-span-overflow": "SP-07",
  "z-index-guess": "SP-05",
  "index-key": "SP-03",
  "safe-area-missing": "SP-16",
  "hero-pill-badge": "ST-12",
};

export const RENDER_GUIDE = {
  "stretch-to-fill": "MSH-04",
  "rounded-same": "ST-04",
  "emoji-icons": "ST-07",
  "dark-command-centre": "ST-10",
  "void": "MSH-03",
  "hero-no-data": "MSH-01",
  "map-not-first": "MP-08",
  "fat-bars": "CH-01",
  "shadow-everything": null,
  "box-soup": "ST-04",
  "pill-clutter": null,
  "modal-on-load": null,
  "gradients": "ST-02",
  "glass": "ST-03",
  "big-number-tiles": "TP-02",
  "long-lines": "SP-12",
  "type-chaos": null,
  "mobile-overflow": "SP-01",
  "broken-placeholder": "SP-17",
  "low-contrast": "AX-01",
  "small-targets": "AX-02",
  "focus-invisible": "AX-03",
  "boxed-everything": "MSH-02",
  "default-font": "ST-05",
  "spacing-entropy": "SP-18",
  "z-index-guess": "SP-05",
  "duplicate-sections": "SP-03",
  "duplicate-sections-severe": "SP-03",
  "grid-orphan": "SP-06",
  "container-drift": "SP-09",
  "default-token-share": "ST-01",
  "vertical-runaway": "SP-02",
  "vertical-runaway-severe": "SP-02",
};

// Two lane ids that are one decision. A waiver naming either covers both.
export const ALIASES = {
  "type-chaos": "type-scale",
  "type-scale": "type-chaos",
};

// The guide id behind any lane rule id, or null when the lane has no canon rule.
export function guideIdFor(lane, id) {
  if (lane === "probe") return null; // the probe lane carries its own `guide` field
  const table = lane === "static" ? STATIC_GUIDE : lane === "render" ? RENDER_GUIDE : null;
  if (!table) return null;
  return Object.prototype.hasOwnProperty.call(table, id) ? table[id] : null;
}

export function canonicalId(id) {
  return ALIASES[id] || id;
}
