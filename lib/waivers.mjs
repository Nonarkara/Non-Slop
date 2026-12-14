// non-slop-skip-file: utility module
// Waiver filtering logic for the probe lane.
// Element waivers from STYLE.md (`rule <id> @ <selector>: reason`) allow
// specific elements to be exempted from probe findings.
import { PROBE_RULES } from "./probe.mjs";

const RULE_FIELD = new Map(PROBE_RULES.filter((r) => r.field).map((r) => [r.id, r.field]));

/**
 * Filter waived findings from probe results.
 * Only waives a finding when EVERY failing element for that rule in that
 * viewport matches a STYLE.md waiver — an unwaived element keeps the finding failing.
 * @param {Object} r - The probe result object from probeUrl
 * @param {Array} waivers - Array of waiver objects { id, selector, why }
 * @returns {Object} { findings, allowed, adjustedCounts, adjustedVerdict }
 */
export function filterWaivedFindings(r, waivers = []) {
  // For each viewport, map `${ruleOrGuideId}|${sel}` -> waiver reason.
  const waivedByViewport = new Map();
  for (const [vpName, vpData] of Object.entries(r.viewports || {})) {
    const waiveMap = vpData?.waiveMap || {};
    const waived = new Map();
    for (const [sel, waiverIndices] of Object.entries(waiveMap)) {
      for (const wi of waiverIndices) {
        const w = waivers[wi];
        if (!w) continue;
        const key = `${w.id}|${sel}`;
        if (!waived.has(key)) waived.set(key, w.why || "waived by STYLE.md");
      }
    }
    waivedByViewport.set(vpName, waived);
  }

  const allowed = [];
  const filteredFindings = [];

  for (const f of r.findings || []) {
    const vpData = r.viewports?.[f.viewport];
    const vpWaived = waivedByViewport.get(f.viewport) || new Map();
    const field = RULE_FIELD.get(f.id);
    // Use the un-sliced full list when present so an unwaived item past index 4 is never dropped.
    const items = (field && Array.isArray(vpData?.[field]))
      ? vpData[field]
      : (Array.isArray(f.evidence) ? f.evidence : null);

    if (!items || !items.length) {
      filteredFindings.push(f);
      continue;
    }

    const guideId = f.guide ? String(f.guide).toLowerCase() : null;
    const waivedItems = [];
    const unwaivedItems = [];
    const reasons = new Set();

    for (const ev of items) {
      const sel = ev && ev.sel;
      const reason = sel
        ? (vpWaived.get(`${f.id}|${sel}`) ?? (guideId ? vpWaived.get(`${guideId}|${sel}`) : undefined))
        : undefined;
      if (reason !== undefined) {
        waivedItems.push(ev);
        reasons.add(reason);
      } else {
        unwaivedItems.push(ev);
      }
    }

    if (waivedItems.length && !unwaivedItems.length) {
      allowed.push({
        ...f,
        evidence: waivedItems.slice(0, 5),
        waivedCount: waivedItems.length,
        allowedReason: [...reasons].join("; ") || "waived by STYLE.md",
      });
    } else if (waivedItems.length) {
      allowed.push({
        ...f,
        evidence: waivedItems.slice(0, 5),
        waivedCount: waivedItems.length,
        allowedReason: [...reasons].join("; ") || "waived by STYLE.md",
      });
      filteredFindings.push({
        ...f,
        evidence: unwaivedItems.slice(0, 5),
        waivedCount: waivedItems.length,
      });
    } else {
      filteredFindings.push(f);
    }
  }

  const counts = { S0: 0, S1: 0, S2: 0, S3: 0 };
  for (const f of filteredFindings) {
    counts[f.severity] = (counts[f.severity] || 0) + 1;
  }

  let verdict = "PASS";
  if (counts.S0 > 0) verdict = "BLOCK";
  else if (counts.S1 > 0) verdict = "REVISE";

  return { findings: filteredFindings, allowed, adjustedCounts: counts, adjustedVerdict: verdict };
}