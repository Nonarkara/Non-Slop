// non-slop-skip-file: utility module
// Waiver filtering logic for the probe lane.
// Element waivers from STYLE.md (`rule <id> @ <selector>: reason`) allow
// specific elements to be exempted from probe findings.
import { PROBE_RULES, probeVerdict } from "./probe.mjs";

const RULES = new Map(PROBE_RULES.map((r) => [r.id, r]));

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
        const why = w.why || "waived by STYLE.md";
        waived.set(key, waived.has(key) ? `${waived.get(key)}; ${why}` : why);
      }
    }
    waivedByViewport.set(vpName, waived);
  }

  const allowed = [];
  const filteredFindings = [];

  for (const f of r.findings || []) {
    const vpData = r.viewports?.[f.viewport];
    const vpWaived = waivedByViewport.get(f.viewport) || new Map();
    const rule = RULES.get(f.id);
    // Use the un-sliced full list when present so an unwaived item past index 4 is never dropped.
    const items = (rule?.items && vpData)
      ? rule.items(vpData)
      : (rule?.field && Array.isArray(vpData?.[rule.field]))
      ? vpData[rule.field]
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
      // Rendered-font rows carry their own waiver matches; every other item is
      // looked up by selector string.
      const own = Array.isArray(ev?.waived)
        ? ev.waived.map((i) => waivers[i]).find((w) => w && (w.id === f.id || w.id === guideId))
        : undefined;
      const reason = own ? (own.why || "waived by STYLE.md") : Array.isArray(ev?.waived) ? undefined : sel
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

  return { findings: filteredFindings, allowed, adjustedCounts: counts, adjustedVerdict: probeVerdict(counts, r.unmeasured) };
}
