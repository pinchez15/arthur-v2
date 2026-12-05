# Candidate 4: round-3 blockers and sub-8 items

Shots are in `shots-4/` at 1440×900 and 1280×800, taken from a production build. Everything below is in the code.

## Round-3 blockers
1. **Prepare preview clipped at 1280.** The table is fixed-layout with a colgroup (before / arrow / after / Rows), and cells break words (`prepare-tab.tsx`).
2. **Story method line truncated.** The title and method line wrap, and the actions sit on their own row (`story-view.tsx`).
3. **Export label and footer truncation.**
   - `labelLimit` scales with the text size: `180 × textScale` (`lib/chart/theme.ts`).
   - Footer lines wrap to the image width at the footer's font size before the footer height is computed (`wrapFooter` in `lib/chart/export.ts`).
   - The export applies the sheet's mark cap (`slice(0, MAX_MARKS)`), so it draws exactly what the sheet showed.
4. **Unavailable server card at opacity 60.** No dimming. The card has a dashed outline and a soft fill. The body text is `#4d4d4d` on `#fafafa` (AA), and the tag is a bordered "Unavailable" chip.

## Round-3 sub-8 items
- **Export:**
  - The caption reads "Preview at 1×" (", same layout as the SVG" when SVG is selected) and "Downloads at W × H px".
  - The Copy button's title says it copies a PNG.
  - Closing the full-size dialog returns focus to the preview button.
- **Landing:** one ink primary. The nav "Open Arthur" is secondary.
- **Touch targets:** `sm`, `md`, `icon` and `icon-sm` buttons grow to 44 px under `max-sm` and `pointer-coarse`. This covers mobile Open Arthur and Import backup.
- **Projects empty state:** a failed sample shows an error toast and re-enables the button, so the user can retry.
- **Prepare:**
  - History rows show "N values changed" (measured by the preview and stored on the audit entry) next to row changes.
  - "What it merged" has a 24 px hit area.
- **Profile:**
  - A constant numeric column draws one centred bar instead of an empty histogram.
  - A failed distribution query shows a message instead of an endless pulse.
- **Rows:**
  - A page that fails to load stops retrying, and its rows say "Couldn't load these rows".
  - The active-cell value in the footer wraps instead of truncating.
- **Sheet:**
  - The box plot footer reads "N boxes · M outlier points".
  - Groups whose values are all blank are still counted in "blank values left out" (tested in `chart-counts.test.ts`).
  - Shelf chips are 28 px with a 24 px option button.
  - The empty-sheet copy mentions each field's menu, not only dragging.
- **Numbers dialog:** both scroll regions are focusable with a visible ring and named.
- **Import:** Import is enabled only when the shown preview was built from the exact current file and options (a settings key), not from a loading flag.

## Found while testing: local persistence (D17)
The offline e2e exposed a serious bug. A new local project's DuckDB database was held in memory, because DuckDB-Wasm only binds non-empty OPFS files and it rewrites `opfs://` names inside ATTACH. The project's data was lost on reload.

The fix:
- Seed the project's OPFS file from a vendored empty database built with the same core.
- Register the handles under plain names, then `ATTACH`/`USE` it.

Close-and-reopen now restores the tables. `e2e/local-offline-privacy.spec.ts` passes: no foreign requests, no request bodies over 512 B, and the project reopens offline.

## Tests
- 143 vitest pass.
- The Playwright e2e passes.
- `tsc` is clean.
