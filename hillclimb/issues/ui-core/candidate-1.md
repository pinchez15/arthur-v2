# Candidate 1: core flow as built

## What the screenshots show
1. **landing**: the only place with the mesh gradient and pill CTAs. It shows a live-rendered sample chart and the local-first promise.
2. **projects-empty → new-project → workspace-first-run**: first-run empty state with three bundled samples. The dialog chooses local or server (server shows as unavailable here, with the reason) and has an assignment-mode switch.
3. **import-preview**: separator, date format, header and "treat as blank" chips (detected from the file), a per-column type override, and "Keep a copy in this browser" (PRD D5). Nothing is stored until Import.
4. **profile**: per-column cards with blank/distinct/mean (or the range for low-cardinality numbers), top values with visible whitespace, mini histograms and plain-language issues. Each issue has a one-click fix that opens a pre-filled step.
5. **rows**: a virtualized grid with mono headers, right-aligned tabular numbers, distinct blanks, and a note that sorting is view-only.
6. **prepare-preview / prepare-steps**: merge similar values. The user ticks groups, and the before/after preview shows rows and values changed, with spaces drawn as "·". After Apply, the step appears in the history with undo/redo (⌘Z / ⇧⌘Z).
7. **sheet-start / sheet-bar / sheet-box**: shelves with typed field chips, plus suggested starting points that each say why. The bar chart has an aggregation label in the shelf and the title. The Explain panel says what the chart shows, what it can't tell you, and what to check; the student writes their own explanation. The footer shows marks, query time and where it was computed.
8. **story**: ordered points, each a chart plus the student's own words, caveats and source.
9. **export**: chart PNG/SVG at slide/doc sizes with a method note, prepared data as CSV/Parquet, and a project backup. Nothing is shared.
10. **overview / projects**: project summary and the project card with mode and assignment badges.

## Design-system evidence (read the code)
- Tokens: app/globals.css (`--color-ink`, canvas steps, hairline, stacked `shadow-card`); 6 px radius `rounded-sm` in app.
- Type: Geist and Geist Mono self-hosted via `next/font`; mono only for field names, types, counts and eyebrows; `tabular-nums` in tables and stats; weights ≤ 600. tailwind-merge is extended so custom text sizes never strip colours (lib/utils.ts, with a test).
- Motion: `motion/react` for view switches, step-list insertion and panel entry, at 150–220 ms ease-out with no spring on data. `MotionConfig reducedMotion="user"` is in components/providers.tsx.
- Charts: lib/chart/theme.ts. The categorical palette was validated with the dataviz validator; the contrast WARN is relieved by the table view and data labels. Bars start at zero; axis titles always render; labels go horizontal when they fit. Vega renders CSP-safe (AST plus interpreter, a loader that refuses URLs).
- Accessibility: every icon button has an aria-label and tooltip; focus rings use `focus-visible:ring`; tabs, radios and switches are Radix primitives with keyboard support.

## Known limits I'd like judged rather than hidden
- Typo variants ("Pyschology", "Bio logy") remain in the bar chart because the script merged only the case/space clusters. Typo matching is a second method in the same form.
