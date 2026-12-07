# Candidate 4: story method engine (PRD §7.9)

Round 3 tied round 2 at 84, with no blocking defects. The judge found one regression: a scatter split with a focus lost its legend and has no direct labels, so nothing named the highlighted group. This round fixes that regression, plus the two other improvements the judge listed. The design is otherwise unchanged from candidates 2 and 3.

## Changes

1. **A focused series is always named on the chart (§7.9: the legend is replaced only where direct labels exist).** In `applyStoryStyle`, when a split can't be direct-labelled (scatter, or a line, stack or area with more than 5 series where only the focus gets labels), the legend now **lists only the focus values** (`legend.values`). The chart says what the accent is, and the gray "everything else" isn't listed, so no two entries share a color. A labelled chart drops the legend, as before. A split chart with no focus and no labels keeps the full legend with a distinct gray ramp (round 3).
   - **Test (extends the invariant the judge asked for):** across every case × {no focus, focus, story off}, plus a 7-series line and stack and a scatter split, every focused series is named, either in a legend entry or by a direct-label layer. The legend entries it shows have distinct colors. (A focused category on a single-series bar is named by its axis label, so the check covers split charts.)
   - **Evidence image:** `evidence/scatter-pair.png`. The standard theme is on top; below, story style with Adelie as the focus shows Adelie in the accent, the rest in gray, and a one-entry legend "Adelie".
2. **Stale focus values can be seen and removed.** The Format panel shows focus values that are no longer on the chart (after a filter or data change) under "Not on the chart now", as struck-through chips with a remove button. They count toward the 20 cap, so they can now be cleared. The check already flags them with its stale `focus.none` message.
3. **Filler headlines.** `headlineKind` removes filler words (is, are, here, there, shown, this...) and time scopes (years, bare numbers, Q1–Q4, H1/H2, FY, month names) before the names-only test. Numbers count toward a takeaway only when they state an amount or a change (`20%`, `$4M`, `3x`, `3 points`), not dates. New cases in the table: "Data is shown", "Here is the revenue" and "Sales Q3 2023" are descriptive; "Revenue is flat" and "Margin rose 3 points in Q3" are takeaways. All earlier cases still pass, including "Revenue by region in 2023" (descriptive), "Biscoe leads" (takeaway) and "Revenue up 20% in 2023" (takeaway).

## PRD

As in candidates 2 and 3: §7.9, §7.7, §4, §8, §9, §10, §11, §7.8. Item 1 keeps §7.9's rule that the legend is replaced only by direct labels.

## Evidence

- `pnpm typecheck`: clean.
- `npx vitest run lib/story`: **94 passed** (1 skipped: the opt-in image render). New: the focus-is-named invariant and 5 headline cases.
- Full suite: 262 passed. The only failures are the three `lib/server` files, which fail identically on a clean `HEAD` (Postgres and network).
- Images in `evidence/`: bar, line, stacked, grouped, area and scatter pairs, all rendered through `buildSpec` → Vega → SVG → PNG.

## Risks

Unchanged: direct labels have no collision avoidance (5-series cap; legend fallback), `headlineKind` is a heuristic at medium severity, and the UI additions need a UI-track climb.
