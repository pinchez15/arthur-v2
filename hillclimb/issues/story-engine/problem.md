# Story method engine: story style, focus, brief and story check (PRD §7.9)

## Problem

PRD v2 makes the story method engine the core of Arthur and the next item in the §11 build order. None of it exists yet:

- Charts render with the standard theme (`lib/chart/theme.ts`, `lib/chart/render.ts`): categorical palette on every split, legends, y gridlines. There is no way to mark a focus value and gray the rest.
- Worksheets have no story-style flag or focus values (`lib/model/schema.ts` `ChartFormat`). The project has no story brief (audience, action, main point).
- Nothing evaluates a chart or a story against the method. `lib/analysis/explain.ts` explains encodings; `lib/analysis/recommend.ts` suggests chart types. Neither checks titles, focus, clutter, sorting or the story's headlines.

## Constraints

- PRD §7.9 is the spec: story brief fields; story style behaviour (gray + one accent on focus values, no info-free gridlines/borders/domain lines, direct labels instead of legend when few enough series, sorted unordered bars unless the author chose an order, never changes data or numbers, off restores the standard theme); story check rules and ids from the §7.9 table, severities high/medium/low, score = 100 − 15·high − 8·medium − 3·low floored at 0, versioned by `engineVersion`.
- §4 and §8: the engine never writes a main point, takeaway, headline or conclusion. Findings critique form and may only name fields and categories, never data values or claims about the data. §11 release gate: a test enforces this.
- §9: the engine lives in `lib/story/` as a pure library: no React, no DOM, no network, no model calls, so the app, server and a future MCP server share it. Same input, same output.
- Project manifests saved before this change must still parse (zod defaults; `MANIFEST_VERSION` stays 1 unless there's a reason).
- New worksheets get story style on by default (§7.9, §11 gate). Existing saved worksheets: decide and justify.
- Keep the existing chart pipeline: DuckDB computes numbers, Vega-Lite draws, strict CSP rendering. No new dependencies without a reason (C7).
- Out of scope for this issue: MCP server (§7.10), classroom (§7.11), plans and brand kit (§7.12), and new UI screens beyond what is needed to set the brief, set focus, toggle story style and read the check. UI polish is a separate UI-track climb.

## Done when

- `lib/story/` exports a story-style spec transform and `checkChart` / `checkStory` returning `{ engineVersion, score, findings[] }` with findings `{ rule, severity, message, fix, target }`.
- Schema carries `format.story`, `format.focus` and `project.brief` with defaults that keep old manifests valid.
- `buildSpec` applies story style when on, and turning it off yields the previous spec byte-for-byte for the same worksheet.
- Vitest covers every §7.9 rule (fires and doesn't fire), the scoring formula, determinism, old-manifest parsing, the style-off identity, and the no-data-values-in-messages gate.
- `pnpm typecheck` and `pnpm test` pass.
