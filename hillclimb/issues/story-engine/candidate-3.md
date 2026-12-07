# Candidate 3: story method engine (PRD §7.9)

Round 2 scored 84 with no blocking defects. This round fixes all five improvements the judge listed. Everything else is unchanged from candidate 2. See that file for the full design: direct labels and one color for every labellable split, `namesOnly` headlines, `mainPoint`, `newWorksheet()`, structured targets, purity and contract tests, the no-data gate, golden off-specs and scenegraph placement.

## Changes

1. **No legend shows two series in the same color.** In `applyStoryStyle`, one color with no focus now applies only to charts whose series direct labels can name: line, area, stacked bar and grouped bar, at most 5 series. Every other no-focus split (scatter, or more than 5 series) gets a distinct gray ramp and keeps its legend. With a focus, the legend is dropped: the accent is the focus and gray is "everything else", which is what the focus means. A new test covers every chart case plus a 7-series line and stack, a scatter split, and three formats (story on, story on with focus, story off). It asserts that any legend still drawn has as many distinct colors as series.
2. **UI input stays inside the manifest schema.** `MAX_FOCUS` (20) and `BRIEF_LIMITS` (500 / 500 / 1000) are exported from `lib/model/schema.ts`, and the zod schema uses them. Focus chips go through `toggleFocus()` in `lib/story/values.ts`, which never grows past `MAX_FOCUS`. Unpicked chips are disabled at the cap, with a note that a focus works best on one or two. The brief textareas set `maxLength={BRIEF_LIMITS[key]}`. Tests: 25 toggles stop at 20 and the result parses with `ChartFormat`; numbers and text toggle as the same value; each brief field parses at its limit and fails one character over; the story view uses the limits.
3. **Headlines.** Bare numbers and years are stripped before the names-only test, so "Revenue by region in 2023" and "2023" are descriptive. A statement word now makes a takeaway from 2 words, so "Biscoe leads" is a takeaway. A number still counts once there are other non-name words: "Revenue up 20% in 2023" is a takeaway. All four are added to the table.
4. **`byTotal` reads large integers that arrive as text** through `toNumber()` (`Number()` with an `isFinite` guard). Tested with a 17-digit string.
5. **Store behaviour test.** It calls `useWorkspace.getState().addWorksheet(...)` on a real store with an empty project, with and without a caller format, and asserts `format.story === true` on the created sheets. This replaces the source regex.

## PRD

Unchanged from candidate 2: §7.9, §7.7, §4, §8, §9, §10, §11, §7.8. Item 1 completes §7.9's "never a rainbow" and "replaced by direct labels" for the charts that can't be labelled. Items 2 and 4 keep §7.1 saves from failing on UI-produced state.

## Evidence

- `pnpm typecheck`: clean.
- `npx vitest run lib/story`: **89 passed** (1 skipped: the opt-in image render). New: the legend invariant across all cases, the scatter no-focus ramp with its legend, `toggleFocus` cap and parse, brief limits, `byTotal` with string integers, 4 headline cases, and the store behaviour test.
- Full suite: 257 passed. The only failures are the three `lib/server` files, which fail identically on a clean `HEAD` (Postgres and network).
- The image render still passes (`SHOTS=1`); evidence PNGs in `evidence/`.

## Risks

Unchanged: direct labels have no collision avoidance (5-series cap; legend fallback), `headlineKind` is a heuristic at medium severity, and the UI additions still need a UI-track climb.
