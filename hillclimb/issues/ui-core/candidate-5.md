# Candidate 5: round-4 blockers and sub-8 items

Shots are in `shots-5/` at 1440×900 and 1280×800, taken from a production build. 164 vitest pass, the Playwright offline/privacy e2e passes, and `tsc` is clean.

## Round-4 blockers
1. **Export footer text overflowing.**
   - The wrapper (`wrapFooter` in `lib/chart/export.ts`) measures each line with canvas in the footer's actual font (`canvasMeasure`, after `document.fonts.load`, with a 2% margin). It breaks over-long words by glyph and continues the current line.
   - Without canvas, it uses a deliberately generous per-glyph table (W/M/CJK ≈ 1 em).
   - SVG lines wider than 70% of the line are pinned with `textLength` and `lengthAdjust="spacingAndGlyphs"`, so another renderer's font can't push them past the edge.
   - The footer is capped at a quarter of the image height. The last kept line ends with "…".
   - The source note input has `maxLength` 240, with a counter near the limit.
   - Tests (`lib/chart/footer-wrap.test.ts`), for every preset: 400 W's wrap inside the width; a 1,000-word note is capped at 25% of the height with an ellipsis; the SVG `textLength` is ≤ the available width.
2. **Sheet name clipped in the sidebar.** Nav labels wrap (`break-words`, `min-h-8`, top-aligned icon) instead of truncating, at both sizes. On touch, rows are 44 px.

## Sub-8 items
- **Export:**
  - The proof is the chosen format. Choosing SVG renders the SVG itself, with the same footer renderer as the download.
  - The caption reads "PNG proof / SVG proof, scaled to fit · downloads at W × H px".
  - "View full size" is a normal secondary button below the image, so no overlay and no clipped focus ring.
  - The button reads "Copy PNG".
- **Dialogs (export, new project, numbers):** enter and exit are driven by Motion (`AnimatePresence` + `forceMount`, open state from a context). The CSS keyframes are gone. The close control is 32 px, or 44 px on touch and small screens.
- **New project:**
  - Create waits for the save. The button shows "Creating…".
  - A failure keeps the dialog open with the name and choices and shows an inline alert.
- **Landing / sample route:** a failed sample creation shows a toast with "Try again".
- **Overview:**
  - For assignments, a "Next in your checklist" card names the rail's next step, with its one primary action (e.g. "Open the profile").
  - Dataset metadata wraps by whole item.
- **Prepare:**
  - The list and the step form crossfade with Motion.
  - "All steps" has a 24 px hit area (44 px on touch).
  - "What it merged" shows each merge's row count (recorded at review).
- **Profile:**
  - Each histogram shows its scale ("Rows per range · tallest N") with a baseline.
  - The min and max labels sit directly under the bars.
  - A "Show the 20 ranges" disclosure lists every range and its rows: visible, keyboard-reachable, and not hover-dependent.
- **Rows:**
  - `aria-activedescendant` is set only while the active row is mounted.
  - A failed page renders one full-width row: "Rows X–Y couldn't be loaded. Try again", which clears the failure and refetches.
  - A failed count says so instead of reading as 0 rows.
- **Sheet:**
  - **Box plots keep the blank category group** when blanks are shown (null-safe joins). It is labelled "(blank)", and bar categories use the same label. "Hide blank groups" drops it.
  - Explain uses plain names ("hours studied", "average hours studied"), matching the chart.
  - The chart picker and tabs are 44 px on touch.
- **Story:**
  - Cards show the mark-limit warning when the sheet does.
  - Numbers and Open sheet are 44 px on touch.
- **Import preview:**
  - A right-edge fade and a cue ("More columns to the right. Scroll the table sideways, or focus it and use the arrow keys") appear while columns continue.
  - Cells wrap (max 260 px) instead of truncating, so no value depends on hover.
