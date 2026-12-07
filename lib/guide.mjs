// non-slop-skip-file: scanner code, not UI
// The field guide is the canon. This parses it so coverage can be computed from
// code instead of a hand-written table that drifts.
//
// The guide holds two kinds of row that both begin with a rule id, and they must
// not be confused:
//
//   definition row  | SP-01 | Horizontal bleed | tells… | R: … | fix… | S0 |
//   fixture row     | SP-01 | S0 | the 1200px box, at every width that overflows |
//
// The fixture rows are Appendix B: what the reference build is expected to emit
// against its own planted fixture. They are the executable falsifier, and they
// are the authority when the two disagree — the guide says so in §Appendix B.
//
// Family prefixes are two OR three letters (MSH-* is the spatial law). A parser
// that only accepts two letters silently loses the ten MSH rules.
//
// RB-* is the runbook family — procedures that trigger rules, not rules — so it
// is marked kind:"runbook" and never counted as an uncovered rule.

const ID_RE = /\b([A-Z]{2,3})-(\d{2})\b/g;
const ROW_RE = /^\|\s*([A-Z]{2,3}-\d{2})\s*\|(.*)$/;
const SEV_CELL = /^[*_`\s]*(S[0-3]|ADVISORY)\b/i;

export const FAMILY_NAME = {
  AX: "Accessibility", CH: "Chrome", CP: "Copy", DV: "Divergence", FM: "Forms",
  HW: "Hallucination", LG: "Logo", LN: "Locale", MO: "Motion", MP: "Media",
  MSH: "Spatial law", NG: "Naming", PR: "Print", RB: "Runbook", SP: "Spatial",
  ST: "Static", TH: "Thai", TP: "Typography", ZH: "Chinese",
};

// Split a markdown table row into cells, ignoring pipes inside backticks and
// escaped pipes (\|) which the guide uses inside inline code.
function cells(rest) {
  const out = [];
  let cur = "", tick = false;
  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i];
    if (ch === "\\" && rest[i + 1] === "|") { cur += "|"; i++; continue; }
    if (ch === "`") { tick = !tick; cur += ch; continue; }
    if (ch === "|" && !tick) { out.push(cur.trim()); cur = ""; continue; }
    cur += ch;
  }
  out.push(cur.trim());
  while (out.length && out[0] === "") out.shift();
  while (out.length && out[out.length - 1] === "") out.pop();
  return out;
}

const clean = (s) => s.replace(/^\*\*|\*\*$/g, "").replace(/^\[~|\]$/g, "").trim();
const bareSeverity = (s) => /^(S[0-3]|ADVISORY)$/i.test(clean(s));

export function parseGuide(text) {
  const ids = new Map();
  const note = (id) => {
    if (!ids.has(id)) {
      const family = id.split("-")[0];
      ids.set(id, {
        id, family, familyName: FAMILY_NAME[family] || family,
        kind: family === "RB" ? "runbook" : "rule",
        name: null, severity: null, severities: [], defined: false,
        fixtureSeverity: null, fixture: null, mentions: 0,
      });
    }
    return ids.get(id);
  };

  for (const m of text.matchAll(ID_RE)) note(m[0]).mentions++;

  for (const line of text.split(/\r?\n/)) {
    const m = line.match(ROW_RE);
    if (!m) continue;
    const row = cells(m[2]);
    if (!row.length) continue;
    const entry = note(m[1]);
    const first = clean(row[0]);

    if (bareSeverity(first)) {
      // Appendix B: id | expected severity | the planted defect
      if (!entry.fixtureSeverity) {
        entry.fixtureSeverity = /^ADVISORY$/i.test(first) ? "S3" : first.toUpperCase();
        entry.fixture = clean(row[1] || "");
      }
      continue;
    }

    if (first && first.length <= 120 && !/^[-:]+$/.test(first) && !entry.name) {
      entry.name = first;
      entry.defined = true;
    }
    const sev = [...row].reverse().find((c) => SEV_CELL.test(c));
    if (sev && !entry.severities.length) {
      // A severity cell may be a range ("S0/S1"), an escalation ("S1→S0") or a
      // condition ("S0 if interactive covered"). Every rung it names is acceptable;
      // an instrument is only wrong when it says something outside the set.
      const found = sev.match(/S[0-3]|ADVISORY/gi) || [];
      entry.severities = [...new Set(found.map((s) => (/^ADVISORY$/i.test(s) ? "S3" : s.toUpperCase())))];
      entry.severity = entry.severities[0] || null;
    }
  }

  const all = [...ids.values()].sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
  return {
    ids, all,
    rules: all.filter((e) => e.kind === "rule"),
    runbooks: all.filter((e) => e.kind === "runbook"),
    families: [...new Set(all.map((e) => e.family))].sort(),
  };
}
