# Candidate 2: round 1 defects fixed

Same flow and screens as round 1 (see candidate-1.md for the full walk-through). Fixes by round-1 finding:

## Blocking defects
- **Toasts over content**: success toasts are gone from import, samples, server upload and "Add to story". The button itself changes to "In story ✓" and opens the story. Only errors and the relink notice toast now.
- **Landing chart axis titles**: the hero chart has a header row ("Species", "Mean (g)"), an x-axis title and a subtitle that names the aggregation and the blank rows left out.
- **Story chart aggregation**: each story point shows the aggregation subtitle under the title.
- **Clipped Rows headers / sidebar names**: grid columns size to their header (up to 280 px) and carry a `title`; nav items carry a `title`.
- **Whitespace dots and placeholders at #888**: the visible-whitespace glyphs and all placeholders use `body` #4d4d4d. Story and export fields use helper text linked by `aria-describedby` instead of placeholder examples.

## Low scores
- **Export (U2, U7)**: a live preview of the first selected chart, rendered by the same path as the download, with the exact output size (e.g. 3200 × 1800 px). The images are now exactly the chosen size: the old fixed −40 px is gone and the footer height is subtracted exactly (test: lib/chart/export-size.test.ts). Every select has a label `for` it, and the copy button has a text label.
- **Import preview**: the grid shows every preview row, and the counts say "First N rows · K blank cells in these rows". Import is disabled while the preview refreshes or has an error. Blank markers are detected once per file, so a student's choice is never re-seeded.
- **New project**: the two mode cards are a real radiogroup with arrow keys, Home/End and roving tabindex. The server tag says "Sign in required" only when signing in would help; otherwise it says "Unavailable". The switch's off track is #888 (non-text 3.5:1) and the switch is 24 px tall with a focus ring.
- **Prepare**: every step-form field associates its label (auto `id` on single controls, a labelled group otherwise), and so do the cluster column/method selects. Each "Keep as" input is named after the values it merges.
- **Sheet**:
  - The chart-type picker is a radiogroup with arrow keys and roving focus. The join-type picker gets the same treatment.
  - A chart change crossfades (150 ms) from the old chart to the new one instead of blanking. It is instant under reduced motion.
  - Zero-spread groups ("Bio logy", one row) draw a dark median tick, so they're visible.
  - "Show the numbers" in the chart footer opens a table of exactly what each mark encodes: the keyboard and screen-reader path to tooltip values.
  - The "Choose a chart" rail step needs a field on a shelf; an empty sheet doesn't count.
  - Shelf-add buttons are visible at rest (60%).
  - The suggestion cards no longer stagger in.
- **Assignment rail**: each step title is a button that goes where the step is done. Manual steps have their own checkbox. The current step has `aria-current="step"`.
- **Profile**: the top-values list has a "Most common values / Rows" header. "Distinct (est.)" replaces the "~" prefix, with a title explaining the estimate. Issue fixes are a visible "Fix" button (not an icon-only wand) that says nothing changes until you apply it. The histogram's accessible name lists the bin counts. The decorative entrance tweens were removed.
- **Projects**: card counts read "1 file · 1 chart".

## Known limits
- The typo variants ("Pyschology", "Bio logy") stay in the chart because the scripted flow only merges the case and space clusters. The typo method is in the same form.
