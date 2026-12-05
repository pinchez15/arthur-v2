# Core UI: landing, projects, workspace, data, sheet, story, export

## Problem
Arthur's core flow is built end to end in local mode. Every screen must score at least 8/10 on all eight rubric dimensions (hillclimb/ui-rubric.md) before it lands. This issue judges the screens a first-time student sees in one pass: landing, projects (empty and with a project), the new-project dialog, the workspace first run, the import preview, the data profile, rows, prepare (merge similar values with a before/after preview, then the step history), the sheet (suggestions, a bar chart, a box plot), the story outline, export, and the project overview.

The screenshots come from `node hillclimb/shoot-app.mjs ui-core <round>`. It drives a real production build in Chrome: it creates an assignment project, imports `public/samples/course_survey.csv` (a deliberately messy survey) through the real file picker, merges two spelling clusters, builds charts from a suggestion, writes an explanation, adds it to the story and opens export. Nothing is staged or mocked.

## Constraints
- PRD §4, §5, §8: students are first-class; Arthur explains what a chart encodes and what it can't support, and never writes conclusions. The "Your explanation" box is deliberately empty until the student writes in it.
- PRD §7.1: local vs server mode is always visible (top bar badge). Server mode isn't configured in this build, so the new-project dialog shows it as unavailable.
- PRD §7.3: source files are never mutated; every step is named and reversible.
- PRD §4, §7.6, §7.8: no sharing, publishing or dashboards.
- docs/DESIGN.md, applied with the CLAUDE.md rules: 6 px radius in-app, pill CTAs only on landing and first-run, `mute` never used for small text, Geist Mono only for technical labels, mesh gradient only on landing and first-run.
- Files: app/page.tsx, components/landing/*, components/projects/*, components/workspace/**, components/ui/*, lib/chart/theme.ts, lib/chart/render.ts, app/globals.css.

## Done when
`node hillclimb/hc.mjs ui ui-core` accepts: every screen scores ≥ 8 on U1–U8 with no blocking defect.
