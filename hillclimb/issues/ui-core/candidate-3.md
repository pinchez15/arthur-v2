# Candidate 3: round 2 blockers and the cross-cutting 7s

Same flow as rounds 1 and 2 (see candidate-1.md). Changes by round-2 finding:

## Blocking defects
- **Export preview unreadable**: the root cause was that exported text didn't scale. A 1600 px slide used 12–15 px text, so it would also be unreadable on a real projected slide. Export text now scales with the image width (`textScale`: 2× for slides, 1.5× for documents), and so do the footer and table images. On top of that:
  - "Full size" opens the image at actual size in a scrollable dialog.
  - "Text printed on the image" lists the title, subtitle, both axis titles and the footer lines at reading size. The full-size image's alt text carries the same.
  - Images are exactly the preset size for charts and tables in PNG and SVG (lib/chart/export-size.test.ts covers every preset). The caption's dimensions come from the preview that is shown. While refreshing, the old preview stays at full contrast with an "Updating preview" status.
- **Prepare undone-step contrast**: no opacity. An undone step keeps body-colour text, gets an "Undone" badge with an icon, and is struck through.

## Cross-cutting
- **Plain labels**: chart titles, axes, legends, tooltips, table headers and suggestion names use plain names ("Average hours studied by major", "Attendance (%)", "Body mass (g)"). Titles the student typed are never changed; shelves and SQL keep the real column names. See lib/query/display-name.ts and its test.
- **Blanks and group sizes**: bar, line and area summaries and box plots now carry per-group "Rows with a value" and "Blank, left out" (SQL tested against DuckDB in lib/query/chart-counts.test.ts). The subtitle on the sheet, story and export says "12 blank values left out". Tooltips and Show the numbers include n.
- **Show the numbers** is also on story points. In box plots it lists the outlier points after the table.
- **Tokens**: elevation recipes use an inset hairline. Containers whose children paint to the edge add `.hairline-over`, so the ring draws above them. The chart palette, axis and ink colours come from lib/design/tokens.ts, which mirrors `--color-*` in globals.css (including new `--color-chart-1..8`). A test fails if they drift.
- **Motion**: the chart crossfade uses Motion's `animate`. The looping progress bars have a static reduced-motion state. The export footnote entrance is gone.
- **24 px targets**: checkboxes keep a 16 px box with a 24 px hit area. Shelf remove buttons are 24 px.

## Per screen
- **Rows**: an ARIA grid with a keyboard model. The grid is one tab stop with `aria-activedescendant`; arrows, Page Up/Down, Home/End and Ctrl+Home/End move the active cell. Enter on a header sorts. Header cells are `columnheader`s, not buttons. The footer shows the active cell's full value. A right-edge shadow and "More columns to the right →" mark horizontal overflow. Cells have a title with the full value.
- **Import preview**: the rows table scrolls sideways in its own focusable region and shows "First 100 rows · 9 columns". "Choose a file" on first run opens the system picker directly. The drop zone shows a focus ring. Sample cards show progress, as does "Try the penguins dataset".
- **Prepare**: before/after is captioned "All N changes, with the rows each one affects", with a Rows column per mapping. "Updating" status, no dimming. No toast after Apply; the new history row is the confirmation. "What it merged" on the history row lists the applied mappings. "Chart this" is secondary outside Profile.
- **Profile**: each histogram bar has a title with its range and count. A screen-reader table lists every bin's range and rows.
- **Sheet**: the field is wider so the sheet name fits. The footer is shorter ("6 ms · in this browser"), so it no longer wraps at 1280. Suggestions say "about N groups" because the count is estimated.
- **Landing**: the headline uses the `display-xl` token; the audience line is Geist.
- **Projects (empty)**: the centred pill is the only primary action.
- **Overview**: dataset rows end in "Profile →" and sheet rows end in an arrow too.
- **Fixture**: the student note now discusses study hours and a limit of the chart.

## Known limits
- The typo variants stay in the chart because the scripted flow only merges the case and space clusters.
- "Choose a chart" in the assignment rail completes when a sheet has a field on a shelf, not on a successful render.
