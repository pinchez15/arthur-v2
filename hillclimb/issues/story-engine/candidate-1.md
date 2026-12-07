# Candidate 1: story method engine (PRD §7.9)

## Decision

Build the engine as a pure library in `lib/story/` with two halves: a **style transform** applied as the last step of `buildSpec`, and a **checker** that evaluates worksheets and stories. Store the author's choices on the existing models (`format.story`, `format.focus`, `project.brief`). Surface them with the smallest UI that lets an author use them: a story-style switch and focus chips in the Format tab, the chart's story check at the top of the Explain tab, and a brief card with a headline read-through and story check at the top of the story view.

## Change

### Schema (`lib/model/schema.ts`)

- `ChartFormat.story?: boolean` and `ChartFormat.focus?: (string | number | boolean | null)[]` (max 20). Both **optional, no zod default**, so a manifest saved before this change parses to exactly the same worksheet object.
- `StoryBrief = { audience, action, bigIdea }` (strings, default `""`), and `Project.brief` defaulting to an empty brief.
- `MANIFEST_VERSION` stays 1: the change is additive and old manifests parse unchanged (tested).

**Defaults, old vs new.** New worksheets get `story: true` (`lib/store/workspace.ts` `addWorksheet`), as §7.9 and the §11 gate require. Worksheets saved before the change have no `story` key and keep the standard theme. Reason: `fingerprint()` in `lib/chart/export.ts` hashes the whole format, and §7.8 promises that an export is flagged stale only when its chart changes. Silently restyling old sheets would change their pixels without changing their fingerprint, so saved exports would claim to be current when they aren't. The story check flags `clutter.style_off` on those sheets, so the author is told and turns it on in one click.

### Style (`lib/story/style.ts`, `applyStoryStyle(spec, w, values)`)

Returns a new spec; never touches `values`, the SQL or any number (tested: input data deep-equal after render, input spec not mutated).

- Declutter for every chart: `config.axis.grid = false`, `config.axisQuantitative = { domain: false, ticks: false }`, `config.view.stroke = null`.
- Heatmap, histogram, box plot, map and table carry meaning in their own color or shape: only decluttered (tested: everything but `config` identical to story-off).
- Color split (`encoding.color` on field `c`): a fixed ordinal scale. With focus: focus series take the accent, the rest `CONTEXT` gray. Without focus: lines all take the accent (they are labelled), stacks and other splits take distinct grays from `GRAYS`, never the categorical palette (§7.9 "never a rainbow").
- Single-series bars with focus: `color` on field `x` through a fixed `{ domain, range }` scale with `legend: null`. No Vega expressions are built from category values, so user data never reaches the expression parser as code (tested: no `indexof` / `datum.x ===` in the spec).
- Accent = the sheet's chosen mark color, else the first categorical color.
- Unordered category bars with `sort: "none"` get `sort: "-y"` (vertical) or `"-x"` (horizontal) in every layer, so the value-label layer stays aligned. An explicit author order (`x_asc`, `asc`, ...) and numeric or date categories are left alone (tested).
- Lines with a split and at most 6 series: an extra text layer labels the last point of each series (window `row_number` per `c`, sorted by `x` descending), legend removed, color scales resolved independently. Labels use body gray for context series and the accent for focus, because the light line gray fails AA for text (DESIGN.md rule on `mute`).
- `buildSpec` calls it last, only when `w.format.story === true`. With story absent or false, the code path is untouched.

### Check (`lib/story/check.ts`)

- `checkChart({ worksheet, values, defaultTitle? })` and `checkStory({ brief, points, defaultTitles? })` return `{ engineVersion: "1", score, findings }`; findings are `{ rule, severity, message, fix, target }`.
- All twelve §7.9 rules, ids and severities as in the PRD table. Thresholds are constants: 5 colors, 3 stack segments, 4 bars, 10 points, 40 words / 2 sentences. `labels.angled` uses the renderer's own angling thresholds.
- `headlineKind()` classifies a headline as missing, default, descriptive (only names fields: "Average mass by species", "Revenue by region", 4 words or fewer with no statement) or takeaway (a statement word or a number and 3+ words). The `story.headlines` rule uses the same classifier; I widened that PRD row to say so.
- Score = `max(0, 100 − 15·high − 8·medium − 3·low)` (`scoreOf`).
- Messages are fixed templates. They may name a field (from the worksheet's shelves, i.e. the author's own column names) and nothing else: no category values, no numbers, no claims. `lib/story/index.ts` adds `defaultTitle(input)` so callers with compile inputs (server, MCP) can pass the generated title.

### UI (minimal; polish is a separate UI-track climb)

- `components/workspace/story-check.tsx`: score badge plus findings (severity word, message, fix) and a standing line that the check looks at form, not meaning.
- Sheet Format tab: story-style switch and focus chips built from the chart's own categories or series (first 24). The title field is relabelled **Headline** with the placeholder "What should the audience take away?" and a note of the default title it will fall back to. Nothing is pre-filled.
- Sheet Explain tab: the chart's story check, computed from the rows on screen.
- Story view: a **Brief** card (audience, action, main point, each a question with no pre-filled answer), the **headlines in order** for the read-through (§7.7), and the story check.

## PRD

§7.9 (brief, story style, story check, rule table, scoring, `engineVersion`), §7.7 (headline read-through), §4 and §8 (author owns the point; nothing generated), §9 (pure library, no network or model calls), §11 (story style on for new worksheets; off restores the standard theme; message test), §7.8 (stale-export promise, which decides the old-sheet default).

## Evidence

- `pnpm typecheck`: clean.
- `npx vitest run lib/story`: **62 passed** (1 skipped: the opt-in image render).
  - `style.test.ts`: story off is **byte-identical to the pre-engine renderer** for 11 chart cases. Golden specs in `tests/fixtures/story-off-specs.json` were produced by running `buildSpec` at `HEAD` (6c75c0a) in a separate worktree before any change, then compared after the change with story absent and with `story: false` plus a focus set. Story on: all 11 cases compile to Vega and parse under `{ ast: true }`, load no URLs, leave data untouched; focus scale, accent, no-focus single color, sorting rules (vertical, horizontal, author order, numeric categories), stacked grays, line labels and legend, label contrast, many-series fallback, declutter-only charts, determinism, input not mutated; old manifest parses with empty brief and no story/focus keys; parsing leaves the export fingerprint unchanged.
  - `check.test.ts`: every rule fires and stays quiet (12 rules), headline classifier table (11 cases), score formula and floor, determinism and no mutation, story rules; **§11 gate**: over 13 chart cases × 4 formats plus stories, all 12 rules fire and no message or fix contains a digit or any category value from the data.
- Full suite: 230 passed, 1 failed + 2 files erroring, all in `lib/server/` (`flow`, `rls`, `engine` signed-link test). They fail identically on a clean checkout of `HEAD` (verified with `git stash`): they need Postgres and network this sandbox doesn't have.
- Rendered output: `evidence/bar-pair.png` and `evidence/line-pair.png` (standard theme on top, story style below), produced by `SHOTS=1 npx vitest run lib/story/render-shots.test.ts` through `buildSpec` → Vega → SVG → PNG.

## Risks

- `headlineKind` is a heuristic. It can call an unusual takeaway "descriptive" or a vague statement a takeaway. Mitigation: the finding is medium severity, explains itself, and never blocks; the word list is one constant to tune with pilot data.
- Old sheets stay in the standard theme until the author turns story style on. That's deliberate (stale-export promise), and the check prompts it.
- The UI additions have not been through the UI judge. They reuse existing components and tokens, but a UI-track climb should follow before release.
