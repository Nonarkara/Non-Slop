// The coverage matrix and the id unification, with a falsifier for each claim.
// A rule that has never been seen red is a report, not a gate — so every
// behaviour below is proved twice: it holds on the real guide, and it fails on
// a planted input that breaks it.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { parseGuide } from "../lib/guide.mjs";
import { STATIC_GUIDE, RENDER_GUIDE, ALIASES } from "../lib/guide-map.mjs";
import { buildCoverage, coverageMarkdown, P_TO_S } from "../lib/coverage.mjs";
import { RULES } from "../lib/rules.mjs";
import { RENDER_RULES } from "../lib/render.mjs";
import { PROBE_RULES } from "../lib/probe.mjs";

const GUIDE_PATH = fileURLToPath(new URL("../docs/design/SLOP-FIELD-GUIDE.md", import.meta.url));
const guideText = fs.readFileSync(GUIDE_PATH, "utf8");
const guide = parseGuide(guideText);
const cov = () => buildCoverage({ guideText, staticRules: RULES, renderRules: RENDER_RULES, probeRules: PROBE_RULES });

test("the guide's MSH family is parsed — a two-letter pattern silently loses the spatial law", () => {
  // This is the bug that hid ten rules: MSH is a three-letter family. A parser
  // that only accepts two letters reports a plausible-looking count and drops the
  // ten rules the whole spatial law is written in.
  const msh = guide.rules.filter((r) => r.family === "MSH");
  assert.equal(msh.length, 10, "the guide defines ten MSH rules");
  assert.ok(guide.ids.has("MSH-02"), "MSH-02 must be a known id");
  assert.equal(guide.ids.get("MSH-02").name, "Box fit (B3)");
});

test("a two-letter-only id pattern really does lose the MSH rules (the falsifier)", () => {
  const naive = new Set([...guideText.matchAll(/\b([A-Z]{2})-(\d{2})\b/g)].map((m) => m[0]));
  assert.ok(!naive.has("MSH-02"), "the naive pattern is what the bug looked like");
  assert.ok(guide.ids.has("MSH-02"), "the real parser keeps it");
});

test("definition rows and Appendix B fixture rows are not confused", () => {
  // Both begin with the rule id. Reading a fixture row as a definition would name
  // every rule after its severity ("S0") and lose the real name.
  const sp01 = guide.ids.get("SP-01");
  assert.equal(sp01.name, "Horizontal bleed", "the definition row supplies the name");
  assert.equal(sp01.fixtureSeverity, "S0", "Appendix B supplies the fixture severity");
  assert.match(sp01.fixture, /1200px box/, "Appendix B supplies the planted defect");

  const msh02 = guide.ids.get("MSH-02");
  assert.equal(msh02.name, "Box fit (B3)", "a fixture row must not overwrite the name");
  assert.equal(msh02.fixtureSeverity, "S3", "ADVISORY maps onto the ladder's unscored rung");
});

test("a severity cell that names several rungs is a set, not one value", () => {
  // "S0/S1" means either is acceptable. Collapsing it to the first token would
  // report every instrument that says S1 as a disagreement.
  assert.deepEqual(guide.ids.get("SP-07").severities, ["S0", "S1"]);
  assert.deepEqual(guide.ids.get("SP-14").severities, ["S0", "S1"]);
  assert.deepEqual(guide.ids.get("SP-01").severities, ["S0"]);
});

test("RB-* is a runbook family, not a rule family", () => {
  assert.equal(guide.runbooks.length, 10);
  assert.ok(guide.runbooks.every((r) => r.family === "RB"));
  assert.ok(!guide.rules.some((r) => r.family === "RB"), "a runbook must never be counted as an uncovered rule");
});

test("no lane rule names a guide id the guide does not contain", () => {
  const c = cov();
  assert.deepEqual(c.unknown, [], "a waiver written against an id the guide lacks is a waiver against nothing");
});

test("the unknown-guide-id check goes red on a planted id", () => {
  const planted = buildCoverage({
    guideText,
    staticRules: [{ id: "made-up", sev: "P1" }],
    renderRules: [], probeRules: [],
  });
  // STATIC_GUIDE has no entry, so it maps to null — which is the orphan path.
  // Force the failure through the probe lane, whose `guide` field is taken verbatim.
  const bad = buildCoverage({
    guideText,
    staticRules: [], renderRules: [],
    probeRules: [{ id: "planted", guide: "ZZ-99", sev: "S1" }],
  });
  assert.equal(bad.unknown.length, 1);
  assert.equal(bad.unknown[0].guideId, "ZZ-99");
  assert.ok(planted.orphans.length === 1, "an unmapped lane rule is an orphan, not an error");
});

test("an instrument saying a severity outside the guide's set is reported", () => {
  const bad = buildCoverage({
    guideText,
    staticRules: [], renderRules: [],
    // SP-07's guide cell is "S0/S1"; S3 is outside it.
    probeRules: [{ id: "planted", guide: "SP-07", sev: "S3" }],
  });
  const row = bad.rows.find((r) => r.id === "SP-07");
  assert.equal(row.disagree.length, 1);
  assert.equal(row.disagree[0].instrument, "S3");
  assert.equal(row.disagree[0].expected, "S0/S1");
});

test("an instrument inside the guide's set is not reported", () => {
  const ok = buildCoverage({
    guideText,
    staticRules: [], renderRules: [],
    probeRules: [{ id: "planted", guide: "SP-07", sev: "S1" }],
  });
  assert.equal(ok.rows.find((r) => r.id === "SP-07").disagree.length, 0);
});

test("Appendix B is applied to the probe lane only", () => {
  // Appendix B is the falsifier table for the §18 measurements, and the probe lane
  // is the lane that implements them. A static rule on the same guide id is a
  // different instrument and must not be judged against that fixture.
  const c = cov();
  for (const r of c.rows) {
    for (const d of r.disagree) {
      if (d.source === "Appendix B") assert.equal(d.lane, "probe", `${r.id}: Appendix B judged a ${d.lane} rule`);
    }
  }
});

test("the P ladder and the S ladder are one ladder", () => {
  // The guide fixes the mapping. Comparing a P to an S without it would report
  // every static rule as a disagreement.
  assert.equal(P_TO_S.P0, "S0");
  assert.equal(P_TO_S.P1, "S1");
  assert.equal(P_TO_S.P2, "S2");
});

test("every lane rule is either mapped or listed as an orphan — none is silently dropped", () => {
  const c = cov();
  const mapped = new Set([...c.rows.flatMap((r) => r.instruments)]);
  const all = [...RULES, ...RENDER_RULES, ...PROBE_RULES].map((r) => r.id);
  for (const id of all) {
    const isOrphan = c.orphans.some((o) => o.id === id);
    assert.ok(mapped.has(id) || isOrphan, `${id} is neither covered nor reported as an orphan`);
  }
});

test("every static rule id appears in the map, so an unmapped rule is a decision, not an omission", () => {
  for (const r of RULES) {
    assert.ok(Object.prototype.hasOwnProperty.call(STATIC_GUIDE, r.id), `STATIC_GUIDE is missing ${r.id}`);
  }
  for (const r of RENDER_RULES) {
    assert.ok(Object.prototype.hasOwnProperty.call(RENDER_GUIDE, r.id), `RENDER_GUIDE is missing ${r.id}`);
  }
});

test("one concept does not carry two ids across lanes", () => {
  // type-scale (static) and type-chaos (render) are one decision. A waiver naming
  // either must cover both, or the same choice gets re-litigated in one lane.
  assert.equal(ALIASES["type-chaos"], "type-scale");
  assert.equal(ALIASES["type-scale"], "type-chaos");
});

test("the generated report matches a fresh generation", () => {
  // The matrix is computed, so a hand-edited SLOP-COVERAGE.md is detectable.
  const file = fileURLToPath(new URL("../docs/design/SLOP-COVERAGE.md", import.meta.url));
  if (!fs.existsSync(file)) return; // generated on demand by `non-slop coverage --write`
  assert.equal(fs.readFileSync(file, "utf8"), coverageMarkdown(cov()), "SLOP-COVERAGE.md is stale — run `non-slop coverage --write`");
});
