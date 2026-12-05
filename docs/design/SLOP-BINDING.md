# SLOP binding — how the field guide binds to a product

This is the guide's binding for **this** repo, which is the canonical home of the
guide and of the instruments that enforce it. A product repo that adopts the guide
writes its own binding next to its own `STYLE.md` and its own instruments; this file
is the shape of that binding and the shared rules.

**The guide:** `docs/design/SLOP-FIELD-GUIDE.md` — "DESIGN-SLOP & LAYOUT-HALLUCINATION
FIELD GUIDE, Dr Non Arkara's edition", v2026.12-non.6, 5 December 2026. This repository
holds the canonical copy: the upstream draft lives outside it, and a change here is a
change to the law. Change it with the reason recorded in the guide's section 16 and the
version line bumped.

**What this file is for.** The guide is a general law for any product. A product has
its own canon, its own instruments and its own named style. A binding says which of
those the guide answers, which of them the guide is answerable to, and which
instruments already exist so the guide extends them rather than forking them.

**Worked example:** `Nonarkara/life` (Life2.0) has a full binding at
`docs/design/SLOP-BINDING.md`. It maps the guide's pattern IDs onto that product's
`THE-BOOK.md` B1–B18, resolves five places where two of its instruments measured the
same thing two ways, and names the nine families that had no instrument at all.

## The shared rules

1. **Precedence.** The human's task and the owner's stated contrast → the product's
   `STYLE.md` → the product's own canon (here `MSH.md`, `ANTI-SPATIAL-HALLUCINATION.md`,
   `AGENTS.md`) → this guide → framework defaults. A pattern in the guide is a suspect,
   not a verdict, until the product's `STYLE.md` has been read.

2. **Extend, do not fork.** Before adding a check, find the instrument that already
   answers the rule. A second report format for the same finding is itself a form of
   slop. This repo already ships `non-slop scan` (static), `non-slop render` (runtime)
   and `non-slop geometry` (declared task budgets).

3. **A threshold is a finding until it has been seen red.** A new check must be run
   against a fixture with the defect planted *and* against a fixture without it, and
   both results recorded. A check that has never failed is not a check.

4. **A threshold is never raised to make a page pass.** A page that fails changes, or
   the owner writes a waiver with an owner, a reason, a `STYLE.md` anchor and an
   expiry date (guide §13.1).

5. **A gate lands only after its baseline exists.** New families land as a report
   first. They become a gate when the owner has seen the baseline and agreed the
   number.

6. **One effective path.** A gate that is not in the product's single verify command
   and its CI workflow does not exist.

7. **Builder ≠ auditor.** A different agent or a human re-renders and re-measures. The
   builder may not sign the verdict. If only one agent is available, the verdict is
   BLOCK until a second pass exists.

8. **No scores in the verdict.** PASS / REVISE / BLOCK come from evidence. Never a
   percentage, never a quota, never an "AI-likeness" number (guide O2). The scanner's
   own `points N` line is a *screen*, not a verdict: it counts findings so a reader
   can see the shape of a report, and it never decides PASS / REVISE / BLOCK on its
   own. A report that quotes only the points has quoted nothing.

9. **Severity vocabulary.** The guide writes S0/S1/S2/S3; the instruments report
   P0/P1/P2. The mapping is fixed and total: **S0 = P0 · S1 = P1 · S2 = P2 · S3 =
   advisory, unscored.** Exit codes are the CLI's, not the ladder's: `0` clean,
   `2` findings at or above the gate level, `1` the tool could not run.

## The instruments this repo ships

| Instrument | What it measures | Use it for |
|---|---|---|
| `non-slop scan` | Static source fingerprints, `STYLE.md`-aware allowlist | A folder, staged files, a URL |
| `non-slop render` | Rendered slop and geometry: overflow, void, stretch, radii, pills, type, contrast, tap targets, focus, map share, 320 reflow | A page, per locale |
| `non-slop geometry` | Declared task budgets against real captures | A product's own task geometry, with a failing mutation |
| `tools/decision-geometry/` | The measurable part of the spatial law, with a fixture and its own tests | Products that adopt it; vendored with a `SOURCE.json` hash |

## Provenance

Guide: "DESIGN-SLOP & LAYOUT-HALLUCINATION FIELD GUIDE — Dr Non Arkara's edition",
v2026.12-non.6, 5 December 2026. Credits, the eight Romney specimens and their
designers, Damir Sokolovsky's unslop methods, and Dr Non Arkaraprasertkul's MSH,
glance path and kinetic grids are in section 16 of the guide.
