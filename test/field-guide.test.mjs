// The visual field guide's machine-checkable patterns, and the falsifier for each.
// A rule that has never been seen red is a report, not a gate. Every rule below is
// proved twice: it fires on a fixture that carries the defect, and it stays quiet on a
// fixture that does not. A rule that fires on both is noise and is fixed, not shipped.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scanTarget } from "../lib/scan.mjs";
import { RENDER_RULES } from "../lib/render.mjs";
import { allowedBy } from "../lib/style.mjs";
import { RULES } from "../lib/rules.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "non-slop-fg-"));
const ids = (res) => new Set(res.findings.filter((f) => f.status === "FAIL").map((f) => f.id));
async function scanOf(files) {
  const d = tmp();
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(d, name), body);
  return scanTarget(d);
}
const rule = (id) => RENDER_RULES.find((r) => r.id === id);
const fires = (id, d, m = {}, x = {}) => { const r = rule(id); assert.ok(r, "no such render rule: " + id); return !!r.test(d, m, x); };

// ── Static rules ────────────────────────────────────────────────────────────────

test("memorised-gradient fires on the #667eea→#764ba2 pair and nowhere else", async () => {
  const bad = await scanOf({ "a.css": ".hero { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); }" });
  assert.ok(ids(bad).has("memorised-gradient"), "the memorised gradient must be caught");
  const good = await scanOf({ "a.css": ".hero { background: linear-gradient(135deg, #0b6e63 0%, #d98b2b 100%); }" });
  assert.ok(!ids(good).has("memorised-gradient"), "a brand gradient is not the memorised one");
});

test("grid-span-overflow fires when a child spans more tracks than the grid has", async () => {
  const bad = await scanOf({ "a.jsx": '<div className="grid grid-cols-6"><div className="col-span-9" /></div>' });
  assert.ok(ids(bad).has("grid-span-overflow"));
  const good = await scanOf({ "a.jsx": '<div className="grid grid-cols-12"><div className="col-span-6" /></div>' });
  assert.ok(!ids(good).has("grid-span-overflow"), "col-span-6 in a 12-column grid is correct");
});

test("z-index-guess fires on an invented layer and not on the overlay scale", async () => {
  const bad = await scanOf({ "a.css": ".x { z-index: 9999; }" });
  assert.ok(ids(bad).has("z-index-guess"));
  const good = await scanOf({ "a.css": ".x { z-index: 1200; } .y { z-index: 1100; } .z { z-index: 1000; }" });
  assert.ok(!ids(good).has("z-index-guess"), "the house scale is not a guess");
});

test("index-key fires on a list keyed by its index", async () => {
  const bad = await scanOf({ "a.jsx": "const Row = ({i}) => <li key={i}>{i}</li>;" });
  assert.ok(ids(bad).has("index-key"));
  const good = await scanOf({ "a.jsx": "const Row = ({id}) => <li key={id}>{id}</li>;" });
  assert.ok(!ids(good).has("index-key"));
});

test("safe-area-missing fires on viewport-fit=cover with no env() compensation", async () => {
  const bad = await scanOf({ "a.html": '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">' });
  assert.ok(ids(bad).has("safe-area-missing"));
  const good = await scanOf({
    "a.html": '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    "b.css": ".bar { padding-bottom: calc(16px + env(safe-area-inset-bottom)); }",
  });
  assert.ok(!ids(good).has("safe-area-missing"), "a compensated safe area is not a finding");
});

test("accent-word fires on one emphasised word and stays quiet on a whole italic heading", async () => {
  const bad = await scanOf({ "a.jsx": "<h1>Build <em>faster</em> with the gauge</h1>" });
  assert.ok(ids(bad).has("accent-word"));
  const coloured = await scanOf({ "a.jsx": '<h1>Build <span className="text-pink-500">faster</span> with the gauge</h1>' });
  assert.ok(ids(coloured).has("accent-word"));
  const whole = await scanOf({ "a.jsx": "<h1><em>Flood notes</em></h1>" });
  assert.ok(!ids(whole).has("accent-word"), "a heading that is entirely italic is a display choice");
  const thai = await scanOf({ "a.jsx": "<h1>น้ำ <em>ท่วม</em> วันนี้</h1>" });
  assert.ok(!ids(thai).has("accent-word"), "Thai is not italicised, and the rule must not invent the tell");
});

test("status-ping fires on a tiny pulsing dot and not on a skeleton bar", async () => {
  const bad = await scanOf({ "a.jsx": '<span className="inline-block h-2 w-2 rounded-full bg-emerald-500 animate-ping" />' });
  assert.ok(ids(bad).has("status-ping"));
  const bar = await scanOf({ "a.jsx": '<div className="h-4 w-32 animate-pulse rounded bg-slate-200" />' });
  assert.ok(!ids(bar).has("status-ping"), "a loading bar is not a status dot");
  const avatar = await scanOf({ "a.jsx": '<div className="h-10 w-10 rounded-full animate-pulse bg-slate-200" />' });
  assert.ok(!ids(avatar).has("status-ping"), "an avatar skeleton is not a 12px status dot");
});

test("transition-all fires on a transition of every property", async () => {
  const bad = await scanOf({ "a.css": ".card { transition: all 200ms ease; }" });
  assert.ok(ids(bad).has("transition-all"));
  const named = await scanOf({ "a.css": ".card { transition: transform 200ms ease, opacity 200ms ease; }" });
  assert.ok(!ids(named).has("transition-all"), "naming the properties is the fix");
});

test("input-under-16 fires on a small text field and not on a desktop-only rule or a checkbox", async () => {
  const bad = await scanOf({ "a.jsx": '<input className="w-full text-sm" type="search" />' });
  assert.ok(ids(bad).has("input-under-16"));
  const css = await scanOf({ "a.css": "input, textarea { font-size: 14px; }" });
  assert.ok(ids(css).has("input-under-16"));
  const desktop = await scanOf({ "a.css": "@media (min-width: 768px) {\n  input { font-size: 14px; }\n}\n" });
  assert.ok(!ids(desktop).has("input-under-16"), "a desktop min-width rule does not zoom a phone");
  const phone = await scanOf({ "a.jsx": '<input className="sm:text-sm" />' });
  assert.ok(!ids(phone).has("input-under-16"), "a breakpoint-only size leaves the phone at the default");
  const box = await scanOf({ "a.jsx": '<input type="checkbox" className="text-sm" />' });
  assert.ok(!ids(box).has("input-under-16"), "a checkbox is not a text field");
  const placeholder = await scanOf({ "a.css": "input::placeholder { font-size: 13px; }" });
  assert.ok(!ids(placeholder).has("input-under-16"), "placeholder text is not the control's own size");
});

test("hero-pill-badge fires on a pill above the headline", async () => {
  const bad = await scanOf({ "a.jsx": '<><span className="rounded-full bg-slate-100 px-3 py-1 text-sm">Introducing our new dashboard</span><h1>Title</h1></>' });
  assert.ok(ids(bad).has("hero-pill-badge"));
  const good = await scanOf({ "a.jsx": '<><h1>Title</h1><span className="rounded-full bg-slate-100 px-3 py-1 text-sm">Flood status</span></>' });
  assert.ok(!ids(good).has("hero-pill-badge"), "a pill below the headline is not a hero badge");
});

test("the new static rules do not fire on the house essay fixture", async () => {
  const res = await scanTarget(path.join(ROOT, "test/fixtures/essay"));
  for (const id of ["memorised-gradient", "grid-span-overflow", "z-index-guess", "index-key", "safe-area-missing", "hero-pill-badge", "accent-word", "status-ping", "transition-all", "input-under-16"]) {
    assert.ok(!ids(res).has(id), id + " fired on a deliberate page");
  }
});

test("one STYLE.md inherited by a whole tree stays one list of rules", async () => {
  // Every file inherits the same allowlist. Without dedupe the rule list grows with the
  // file count, and a scan gets slower the bigger the project gets.
  const d = tmp();
  fs.writeFileSync(path.join(d, "STYLE.md"), "## Allow\n- rule glass: a legibility veil over live map imagery\n");
  for (let i = 0; i < 12; i++) fs.writeFileSync(path.join(d, `f${i}.tsx`), `export const C${i} = () => <p>x</p>;\n`);
  const res = await scanTarget(d);
  assert.equal(res.style.rules, 1, "the allowlist grew with the file count: " + res.style.rules);
  assert.equal(res.style.warnings.length, 0, "the same warning repeated per file");
});

test("the scanner never reads a build output directory", async () => {
  // A compiled bundle is vendor code, not source. Reading it produces findings from
  // minified third-party code and teaches the owner to ignore the scan.
  const d = tmp();
  fs.mkdirSync(path.join(d, ".open-next/assets/chunks"), { recursive: true });
  fs.writeFileSync(path.join(d, ".open-next/assets/chunks/app.js"), "const a=1;export default a;");
  fs.writeFileSync(path.join(d, "page.tsx"), "export const Page = () => <h1>Hello</h1>;\n");
  const res = await scanTarget(d);
  assert.equal(res.filesScanned, 1, "the build output was scanned: " + res.filesScanned + " files");
  assert.ok(!res.findings.some((f) => (f.rel || "").includes(".open-next")), "a finding came from the build output");
});

test("the visual-slop guide is reachable from the skill and the contract, and names its gates", () => {
  const guide = fs.readFileSync(path.join(ROOT, "skills/detect/references/visual-slop.md"), "utf8");
  const skill = fs.readFileSync(path.join(ROOT, "skills/detect/SKILL.md"), "utf8");
  const agents = fs.readFileSync(path.join(ROOT, "AGENTS.md"), "utf8");
  assert.match(skill, /references\/visual-slop\.md/, "the detect skill must point at the guide");
  assert.match(agents, /skills\/detect\/references\/visual-slop\.md/, "the contract must point at the guide");
  // Every gate the guide claims is measured must actually be a rule, and every rule the
  // guide names must exist. A guide that drifts from the code is a lie with a table.
  for (const id of ["memorised-gradient", "grid-span-overflow", "z-index-guess", "index-key", "safe-area-missing", "hero-pill-badge"]) {
    assert.ok(RULES.some((r) => r.id === id), "the guide names a static rule that does not exist: " + id);
    assert.ok(guide.includes(id), "the guide does not mention its own rule: " + id);
  }
  for (const id of ["spacing-entropy", "duplicate-sections", "grid-orphan", "container-drift", "default-token-share", "vertical-runaway"]) {
    assert.ok(RENDER_RULES.some((r) => r.id === id), "the guide names a render rule that does not exist: " + id);
    assert.ok(guide.includes(id), "the guide does not mention its own rule: " + id);
  }
  // The calibration section is the part that stops a false finding from teaching the
  // owner to ignore the instrument. It must survive editing.
  assert.match(guide, /when not to flag/i);
  assert.match(guide, /rule of evidence/i);
});

// ── Render rules: the threshold must bite ──────────────────────────────────────

test("spacing-entropy is a signal, not a gate: it informs and never decides", () => {
  assert.ok(fires("spacing-entropy", { spacingDistinct: 21 }));
  assert.ok(!fires("spacing-entropy", { spacingDistinct: 20 }));
  assert.ok(!fires("spacing-entropy", {}));
  assert.equal(rule("spacing-entropy").w, 0, "a SIGNAL must carry no points");
});

test("default-token-share is a signal, not a gate", () => {
  assert.ok(fires("default-token-share", { slopDefaultShare: 0.61 }));
  assert.ok(!fires("default-token-share", { slopDefaultShare: 0.6 }));
  assert.equal(rule("default-token-share").w, 0, "a SIGNAL must carry no points");
});

test("z-index-guess bites on layer count and on a layer above the toast", () => {
  assert.ok(fires("z-index-guess", { zIndexDistinct: 7 }));
  assert.ok(!fires("z-index-guess", { zIndexDistinct: 6 }));
  assert.ok(fires("z-index-guess", { zIndexDistinct: 2, zIndexMax: 1300 }));
  assert.ok(!fires("z-index-guess", { zIndexDistinct: 2, zIndexMax: 1200 }));
});

test("duplicate-sections bites on a content loop", () => {
  assert.ok(fires("duplicate-sections", { duplicateSections: 1 }));
  assert.ok(!fires("duplicate-sections", { duplicateSections: 0 }));
});

test("the severe duplicate tier is its own rule, so an allowance cannot hide it", () => {
  assert.ok(fires("duplicate-sections-severe", { duplicateSectionsSevere: 1 }));
  assert.ok(!fires("duplicate-sections-severe", { duplicateSectionsSevere: 0 }));
  // An allowance for the ordinary tier must not swallow the severe one.
  const allowed = allowedBy({ file: "STYLE.md", rules: [{ id: "duplicate-sections", why: "x" }], fonts: new Map(), colours: new Map(), phrases: [], markers: [], warnings: [] }, null, { id: "duplicate-sections-severe" }, "a.html");
  assert.equal(allowed, null, "the severe tier must not be covered by the ordinary tier's allowance");
});

test("a short summary is not a duplicate of a long chapter", async (t) => {
  let chromium;
  try { ({ chromium } = await import("playwright")); } catch { t.skip("playwright is not installed"); return; }
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const { inPageMetrics } = await import("../lib/render.mjs");
    // The Dao De Jing reader case (5 December 2026): a chapter's one-line summary
    // scored 0.83 containment against an unrelated chapter's reading, because
    // character 3-grams of short Latin text are mostly common letter sequences.
    // Only the two identical chapters may count.
    const summary = "Start here: a name helps you point, but it can never hold the whole thing. The moment you name something, you have made it smaller.";
    let seed = 7; const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const vocab = ["water", "people", "house", "night", "quiet", "road", "field", "stone", "light", "hand", "word", "door", "tree", "rain", "book"];
    const chapter = Array.from({ length: 220 }, () => vocab[Math.floor(rand() * vocab.length)]).join(" ");
    // A short panel whose words are quoted verbatim inside the long chapter: a
    // quote is not a content loop. Under min-normalisation this scored 0.92.
    const quote = "the water level people house night quiet road field stone";
    await page.setContent(`<!doctype html><html><body>
      <section class="summary">${summary}</section>
      <section class="quote">${quote}</section>
      <section class="chapter">${chapter} ${quote}</section>
      <section class="copy">${chapter} ${quote}</section>
    </body></html>`);
    const d = await page.evaluate(inPageMetrics);
    assert.equal(d.duplicateSections, 1, "only the two identical chapters may count as duplicates, got " + d.duplicateSections);
    assert.ok(fires("duplicate-sections", d), "a real content loop must still fire");
    await page.close();
  } finally { await browser.close(); }
});

test("grid-orphan bites when the last row strands one item", () => {
  assert.ok(fires("grid-orphan", { orphanRows: 1 }));
  assert.ok(!fires("grid-orphan", { orphanRows: 0 }));
});

test("container-drift bites on more than one container width", () => {
  assert.ok(fires("container-drift", { containerMaxWidths: 3 }));
  assert.ok(!fires("container-drift", { containerMaxWidths: 2 }));
});

test("vertical-runaway has two tiers and exempts a data surface", () => {
  assert.ok(fires("vertical-runaway", { scrollHeightScreens: 11, dataShareFirstScreen: 0.1 }));
  assert.ok(!fires("vertical-runaway", { scrollHeightScreens: 11, dataShareFirstScreen: 0.8 }), "a data surface is not a marketing page");
  assert.ok(fires("vertical-runaway-severe", { scrollHeightScreens: 21, dataShareFirstScreen: 0.1 }));
  assert.ok(!fires("vertical-runaway-severe", { scrollHeightScreens: 21, dataShareFirstScreen: 0.8 }));
  assert.ok(!fires("vertical-runaway", { scrollHeightScreens: 9, dataShareFirstScreen: 0.1 }));
});

// ── The same rules, measured in a real browser ─────────────────────────────────

test("the new metrics are measured in a real browser, on a page that carries the defects", async (t) => {
  let chromium;
  try { ({ chromium } = await import("playwright")); } catch { t.skip("playwright is not installed"); return; }
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const { inPageMetrics } = await import("../lib/render.mjs");
    await page.setContent(fs.readFileSync(path.join(ROOT, "test/fixtures/field-guide/bad.html"), "utf8"));
    const d = await page.evaluate(inPageMetrics);
    assert.ok(d.spacingDistinct > 20, "spacing entropy was not measured: " + d.spacingDistinct);
    assert.ok(d.zIndexDistinct > 6, "z-index entropy was not measured: " + d.zIndexDistinct);
    assert.ok(d.orphanRows >= 1, "the stranded grid row was not measured: " + d.orphanRows);
    assert.ok(d.containerMaxWidths > 2, "container drift was not measured: " + d.containerMaxWidths);
    assert.ok(d.duplicateSections >= 1, "the duplicated section was not measured: " + d.duplicateSections);
    assert.ok(fires("spacing-entropy", d), "spacing-entropy must fire on the measured page");
    assert.ok(fires("grid-orphan", d), "grid-orphan must fire on the measured page");
    assert.ok(fires("container-drift", d), "container-drift must fire on the measured page");
    assert.ok(fires("duplicate-sections", d), "duplicate-sections must fire on the measured page");

    await page.setContent(fs.readFileSync(path.join(ROOT, "test/fixtures/field-guide/good.html"), "utf8"));
    const g = await page.evaluate(inPageMetrics);
    assert.ok(g.spacingDistinct <= 20, "spacing entropy fired on a clean page: " + g.spacingDistinct);
    assert.ok(g.orphanRows === 0, "grid-orphan fired on a clean page: " + g.orphanRows);
    assert.ok(g.containerMaxWidths <= 2, "container-drift fired on a clean page: " + g.containerMaxWidths);
    assert.ok(g.duplicateSections === 0, "duplicate-sections fired on a clean page: " + g.duplicateSections);
    await page.close();
  } finally { await browser.close(); }
});

// ── The long-form document exemption (added 2026-12-05) ─────────────────────────
// Proven on the Dao De Jing reader: a 594-screen book reported as a runaway
// landing page, its 81 chapters reported as duplicate sections (each chapter's
// panels are nested inside the chapter, so containment is 1 by definition), its
// closed overlay scrims reported as a wall on load, and a 10px metadata label
// reported as a 101em prose line. Each rule still has to fire on a page that
// really carries the defect, so both sides are proved here.

const THAI = "ความเงียบคือคำตอบที่หายไปจากห้องเรียนของฉันในวันที่ครู่นั่งอยู่กับไม้เรียวชิ้นเดียวกับนักเรียนทั้งห้อง";
const LONGFORM_CSS = `body{font-family:"IBM Plex Sans Thai",sans-serif;margin:0}
  .scrim{position:fixed;inset:0;background:rgba(0,0,0,.55)}
  .scrim.closed{opacity:0;visibility:hidden}
  .meta{font-size:10px;letter-spacing:.1em;width:1000px;white-space:nowrap}
  p{max-width:30em;font-size:17px}`;

// Each unit gets text of its own, so the only containment left in the page is the
// panel inside its own chapter — which is structure, not repeated content.
const uniq = (seed, len) => { let x = (seed * 2654435761) % 4294967296; let out = ""; for (let k = 0; k < len; k++) { x = (x * 1103515245 + 12345) % 2147483648; out += String.fromCharCode(97 + (x % 26)); } return out; };
const docPage = ({ sections, painted, tall }) => `<!doctype html><html lang="th"><head><meta charset="utf-8"><style>${LONGFORM_CSS}</style></head>
<body><div class="scrim ${painted ? "" : "closed"}"></div>
<p class="meta">${"ORIGINAL TEXT · 道德經 · 王弼 · ".repeat(8)}</p>
${Array.from({ length: sections }, (_, i) => `<section id="ch${i}"><h2>บทที่ ${i}</h2><p>${uniq(i, 40)} ${THAI} ${THAI} ${THAI}</p><section class="panel"><h3>ลองทำ</h3><p>${uniq(i + 100, 40)} ${THAI} ${THAI}</p></section></section>`).join("\n")}
<div style="height:${tall}px"></div></body></html>`;

test("a long-form document is not a runaway page, a duplicate, a wall on load or a long line", async (t) => {
  let chromium;
  try { ({ chromium } = await import("playwright")); } catch { t.skip("playwright not installed"); return; }
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const { inPageMetrics } = await import("../lib/render.mjs");

    await page.setContent(docPage({ sections: 25, painted: false, tall: 400000 }));
    const d = await page.evaluate(inPageMetrics);

    assert.equal(d.modalOnLoad, false, "a closed overlay must not read as a wall on load");
    assert.equal(d.duplicateSections, 0, "a panel nested inside its chapter is structure, not repeated content: " + d.duplicateSections + " " + JSON.stringify(d.duplicateSectionExamples));
    assert.equal(d.longFormDocument, true, "25 content units should mark this a long-form document");
    assert.ok(!fires("vertical-runaway", d), "a long document is not a runaway landing page");
    assert.ok(!fires("vertical-runaway-severe", d), "a long document is not a severe runaway");
    assert.ok(d.defaultFont === false, "a Thai page set in a Thai house face is not a default-font page");
    assert.ok(d.maxLineEm > 0, "the measure was not measured at all: " + d.maxLineEm);
    assert.ok(d.maxLineEm <= 32, "a 10px metadata label (1000px wide = 100em) is not a reading measure: " + d.maxLineEm);
    assert.ok(!fires("long-lines", d), "long-lines fired on a 30em column: " + d.maxLineEm);

    await page.close();
  } finally { await browser.close(); }
});

test("the same rules still fire on a page that really carries the defects", async (t) => {
  let chromium;
  try { ({ chromium } = await import("playwright")); } catch { t.skip("playwright not installed"); return; }
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const { inPageMetrics } = await import("../lib/render.mjs");

    // A landing page: a painted overlay, two identical sections, a 100em prose
    // block, three headings and a very tall page.
    const body = `${THAI} ${THAI}`;
    const runaway = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${LONGFORM_CSS}</style></head>
<body><div class="scrim"></div>
<section><h2>Same</h2><p>${body}</p></section>
<section><h2>Same</h2><p>${body}</p></section>
<section><h2>Three</h2><p style="max-width:none;width:1100px">${body}</p></section>
<div style="height:300000px"></div></body></html>`;
    await page.setContent(runaway);
    const d = await page.evaluate(inPageMetrics);

    assert.equal(d.modalOnLoad, true, "a painted overlay must still read as a wall on load");
    assert.ok(fires("modal-on-load", d), "modal-on-load must fire on a painted overlay");
    assert.ok(d.duplicateSections >= 1, "two identical sections must still be caught: " + d.duplicateSections);
    assert.ok(fires("duplicate-sections", d), "duplicate-sections must fire on repeated content");
    assert.ok(d.maxLineEm > 32, "a 100em prose block must still be caught: " + d.maxLineEm);
    assert.ok(fires("long-lines", d), "long-lines must fire on a wide prose block");
    assert.equal(d.longFormDocument, false, "three content units is a landing page, not a document");
    assert.ok(fires("vertical-runaway", d), "vertical-runaway must fire on a runaway landing page");

    await page.close();
  } finally { await browser.close(); }
});
