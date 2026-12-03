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

test("hero-pill-badge fires on a pill above the headline", async () => {
  const bad = await scanOf({ "a.jsx": '<><span className="rounded-full bg-slate-100 px-3 py-1 text-sm">Introducing our new dashboard</span><h1>Title</h1></>' });
  assert.ok(ids(bad).has("hero-pill-badge"));
  const good = await scanOf({ "a.jsx": '<><h1>Title</h1><span className="rounded-full bg-slate-100 px-3 py-1 text-sm">Flood status</span></>' });
  assert.ok(!ids(good).has("hero-pill-badge"), "a pill below the headline is not a hero badge");
});

test("the new static rules do not fire on the house essay fixture", async () => {
  const res = await scanTarget(path.join(ROOT, "test/fixtures/essay"));
  for (const id of ["memorised-gradient", "grid-span-overflow", "z-index-guess", "index-key", "safe-area-missing", "hero-pill-badge"]) {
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
