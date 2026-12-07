# Candidate 2: story method engine (PRD §7.9)

Round 1 scored 77 with one blocking defect. This round fixes the defect and works through every improvement the judge listed. Four ideas are adopted from the rival and credited below.

## Blocking defect from round 1: fixed

**Direct labels and one color, for every split chart (§7.9 P0).** `lib/story/style.ts` now labels lines, areas, stacked bars and grouped bars:

- **Lines:** a label at the last point of each series.
- **Stacked bars:** a label in the middle of each segment of the largest stack. It uses a Vega-Lite `stack` transform with the same `order` (`c` ascending) as the marks, so each label lands in its own segment.
- **Areas:** a label in the middle of each band at the right edge.
- **Grouped bars:** a label along each bar of the largest group.

In all four, the legend is removed (`legend: null`).

With no focus and at most `MAX_DIRECT_LABELS` (5) series, every series is drawn in **one color**, the accent. Stacks get a hairline in the canvas color between segments so they stay separate. With more than 5 series and no focus, labels can't name them all, so story style falls back to a distinct gray ramp and keeps the legend (never the categorical palette). The check then flags `color.too_many`. With a focus and more than 5 series, only the focus series are labelled, and everything else is gray context.

Grouped bars: in v1 a bar chart with a Color field draws overlapping bars. Story style adds `xOffset`/`yOffset` so they sit side by side. I logged making this the standard theme too as an open question in `docs/BUILD-READINESS.md`, because that changes v1 output and fingerprints.

**Label text contrast.** Text on a filled mark is ink or white, whichever has more contrast (WCAG luminance). End labels on lines are 14 px bold, which counts as large text, so they need 3:1. Context series use body gray, and the accent is kept because it passes (tested ≥ 3:1).

**Sort order across layers.** The scenegraph test showed Vega-Lite drops a field sort that spans layers with different data, and falls back to alphabetical order. Story style now writes the value order as an explicit list (`byTotal`: totals, largest first, ties in first-seen order) on every layer. Labels and bars therefore share one order, and the largest stack really is drawn first (asserted in the scenegraph).

## Improvements from the judge

1. **Headline classifier.** `namesOnly(title, fields)` (rival's idea) runs first. A headline made only of the chart's own field names, its axis titles and plot words ("over", "by", "sum of", "monthly", "trend"...) is descriptive. Ambiguous words (over, under, up, down, per) are removed from the statement list. These cases are tested: "Revenue over time", "Sum of revenue over time", "Mass over flipper length", "Monthly revenue trend". A test also asserts that **every compiler default title** counts as names only.
2. **`color.too_many`** fires only when the chart actually draws more than 5 colors: story off with the palette, or story on with the gray ramp. The message says "color" or "shade" to match.
3. **`focus.none`** follows what the author can do. `focusChoices()` is the one source for the check and the Format panel chips. It returns series when the chart is split, otherwise bar categories, including **numbers**, and never dates. Focus values are compared as text (`3` matches `"3"`). A stored focus that matches nothing on the chart fires `focus.none` with a stale message.
4. **Renamed `bigIdea` to `mainPoint`** in the schema, check, UI and tests, to match §7.9 and §10 (rival).
5. **`newWorksheet()` factory** in `lib/model/schema.ts` (rival) owns the §11 gate. It sets `story: true` even when the caller passes a format, and keeps an explicit `false`. `addWorksheet` uses it. Tests cover the factory and that the store calls it.
6. **Purity test (§9)** checks the imports of every non-test file in `lib/story` against an allowlist, and checks for no `fetch(`, `window.`, `document.`, `localStorage`, `Date.now`, `new Date()`, `Math.random` or `crypto.`. It also checks that `theme.ts`, which is imported for the font, only imports tokens. A **contract snapshot** pins `ENGINE_VERSION`, `RULES` (id, scope, severity), `PENALTY` and `LIMITS`, so a change forces a version bump. Rules and limits now live in one table (`RULES`, `LIMITS`).
7. **Default titles reach the check.** The Explain panel passes `defaultTitle` (the compiled title when none is typed) and the axis titles. The story view passes each point's default title and fields from its pinned snapshot result.
8. **Structured `Target`** (rival): `{kind: "worksheet" | "point", id}`, `{kind: "brief", field}` or `{kind: "story"}`. There is one `brief.missing` finding per empty field, each targeting its own field.
9. **Stronger gate test.** No digits. No claim words (because, caused, increased, grew, trend, significant, correlated, "is the highest"...). No raw, `en-US` locale-formatted or rounded data number. No category value longer than two characters. It runs over 13 chart cases × 4 formats plus stories, and all 12 rules fire.
10. **Temporal bars are never re-sorted.** Value checks are shared in `lib/story/values.ts` (`isCategory` excludes ISO date strings and agrees with `allDates`). `labelsAngled` now has one owner, which the renderer's `angleLabels` imports, and the golden off-specs prove the renderer output is unchanged.
11. **PRD table restored.** The `story.headlines` wording question, the grouped-bar question and the no-focus color question are in `docs/BUILD-READINESS.md` for Nate, not edited into the PRD.
12. **One-click fixes** in the check list (rival): "Turn on story style" for `clutter.style_off` and "Sort by value" for `sort.unsorted`.

Unchanged from round 1: the schema stays additive (`format.story`, `format.focus` optional with no default, `project.brief` defaulted), so old manifests parse and their export fingerprints don't change. Old sheets keep the standard theme until the author turns story style on, because silently restyling them would make saved exports look current when they aren't (§7.8). The engine is pure and deterministic, and the off path is byte-identical.

## PRD

§7.9 (brief, story style including direct labels and one color, check, rules, scoring, `engineVersion`), §7.7 (headline read-through), §4 and §8 (author owns the point), §9 (pure library), §11 (new sheets in story style, off restores the standard theme, no-data message gate), §7.8 (stale-export promise), §10 (`mainPoint`).

## Evidence

- `pnpm typecheck`: clean.
- `npx vitest run lib/story`: **80 passed** (1 skipped: the opt-in image render).
  - Golden: story off (absent or `false` with a focus set) is byte-identical to `buildSpec` at `HEAD` 6c75c0a for 11 chart cases, before and after the `labelsAngled` refactor.
  - Scenegraph (stacked, real Vega run): both labels land inside their own segment rectangles, positions accumulated through group offsets. The largest stack is drawn first.
  - Style: one color with hairlines and no legend for no-focus splits. Gray ramp and legend past 5. Area right-edge labels. Grouped bars offset and labelled along the bar. Line label text contrast ≥ 3:1 at 14 px bold. Focus-only labels past the limit. Numeric focus. Temporal bars not re-sorted. Explicit value order on every layer. Declutter-only charts. No mutation. Determinism.
  - Check: every rule fires and stays quiet; headline table (16 cases); default titles are names only; numeric, stale and date focus; `color.too_many` only for drawn colors; per-field brief findings with targets; score formula; contract snapshot; purity; no-data gate.
  - Model: `newWorksheet` defaults and the store's use of it; old manifest parses with an empty brief; fingerprints unchanged.
- Full suite: 248 passed. The only failures are the three `lib/server` files (`flow`, `rls`, `engine` signed link), which fail identically on a clean `HEAD`; they need Postgres and network.
- Images: `evidence/{bar,line,stacked,grouped,area}-pair.png`, standard theme on top and story style below, rendered through `buildSpec` → Vega → SVG → PNG.

## Credit to the rival

Adopted: `namesOnly` with plot words, the `mainPoint` name, the `newWorksheet()` factory, the structured `Target` with per-field brief findings, the purity and contract tests, the stack-transform label placement with contrast-picked text, and one-click fixes.

Not adopted: extra right padding for end labels. Autosize `fit` already includes text extents, and the padding left an empty band in the rendered PNG in round 1.

## Risks

- Direct labels have no collision avoidance. Series that end close together, or thin segments, can crowd their labels. Past 5 series, story style falls back to the legend. Vega's `label` transform is the P1 path.
- `headlineKind` is still a heuristic. Its findings are medium severity and explain themselves.
- The UI additions have not been through the UI judge. They reuse existing components and tokens.
