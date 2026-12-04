# Candidate 2: Arthur MVP stack

Changes from round 1: closed both blocking defects (chart egress, box plot), named every layer, cut two dependencies, adopted the rival's byte-exact fixture and built it, and added Nate's UI requirements (TypeScript, shadcn/ui, Motion, `docs/DESIGN.md`, every screen ≥ 8/10 by the Codex UI judge).

## Decision

A static, client-only React + TypeScript SPA built by Vite. No server code, no accounts, no API routes. All data work runs in one dedicated Web Worker on DuckDB-Wasm.

**Next.js vs TypeScript.** Nate allowed "Next.js or TypeScript". TypeScript is used everywhere; Next.js is not, because Arthur has nothing for a server to do (§1, §9). A static export would keep Next's server-shaped routing and image/font pipelines without using them, and fight the worker + WASM asset handling. Both the rival and the round-1 judge chose React + Vite independently.

| Layer | Choice (npm, checked 2026-12-04) | PRD | Studio default |
|---|---|---|---|
| Language, packages | TypeScript strict, pnpm | — | Kept |
| Framework, build | React 19.3 + Vite 8.4, one static `dist/` | §9 | Next.js dropped (above) |
| Components | shadcn/ui (CLI 4.24, Radix primitives), **restyled to DESIGN.md tokens**; lucide-react icons, one stroke weight | §8 | Kept |
| Styling | Tailwind 4.3; DESIGN.md tokens as CSS variables in `@theme` (colors, radius, spacing, the 5 elevation levels as stacked shadows) | — | Kept |
| Motion | Motion 15 (`motion/react`): panel enter/exit, chart-type morphs, prep-step insertion in history. 120–250 ms, no spring overshoot on data, `MotionConfig reducedMotion="user"` at the root | Nate | New |
| Fonts | Geist + Geist Mono, self-hosted via `@fontsource-variable/geist` 5.3 and `geist-mono` 5.3, precached. No font CDN (an offline and privacy leak otherwise) | §7.1, §9 | New |
| Auth, DB, jobs | None. Clerk, Supabase and Inngest dropped | §3.2, §4, §9 | Dropped |
| Query engine | `@duckdb/duckdb-wasm` 1.33 in a dedicated worker; `selectBundle()` feature-detects EH vs MVP so it runs without cross-origin isolation | §7.2, §9 | New |
| Worker RPC | Typed `postMessage` protocol (a discriminated union in `src/worker/protocol.ts`); Arrow IPC buffers sent as transferables. **Comlink dropped**: about 40 lines of our own code, and no proxies hiding what crosses the boundary | §7.2, §9 | — |
| Persistence | Project manifest (versioned, Zod 4 validated) in IndexedDB via idb-keyval 6.3. Source copies in OPFS. **Commit order:** OPFS write → fsync/close → hash → then the manifest commits the source reference. A crash mid-copy leaves the previous manifest valid | §7.1, §9 | Supabase dropped |
| UI state | Zustand 5. Kept because shelves, worksheets and dashboard tiles subscribe to small slices of one large project store; context + reducer would re-render the canvas on every shelf drop | §7.5 | — |
| Grid | TanStack Virtual 3 over a **windowed cache**: at most 3 pages × 200 rows and 8 MB in memory; pages fetched by `row_number` keyset, not `OFFSET`, so a deep jump stays O(page). **TanStack Table dropped**; the grid is ~200 lines over shadcn table styles | §7.3 | — |
| Charts | Vega-Lite 6.5 + vega-embed 7.4 (lazy-loaded), see the chart contract below | §7.5, §7.6, §7.8, §9 | New |
| Dashboard, shelves | react-grid-layout 2.4, @dnd-kit/core 6.3. Introduced in build steps 3–4, not in slice 1 | §7.5, §7.6 | New |
| Project ZIP | fflate 0.8, streaming | §7.1, §9 | New |
| XLSX | SheetJS CE, bundled, in the worker, with its own tested size limit (it loads the whole workbook) | §7.2 | New |
| PWA | vite-plugin-pwa 2.0, `injectManifest`. `maximumFileSizeToCacheInBytes` raised for the DuckDB `.wasm` (above Workbox's 2 MB default). Same-origin JSON and Parquet extension files are precached | §7.1 | New |
| Hosting | **Vercel, static output only**: no functions, Web Analytics and Speed Insights off | §9 | Kept, narrowed |
| Tests | Vitest 5 (protocol, manifest migrations, SQL builders, chart compiler); Playwright 1.65 (e2e, offline, privacy, benchmarks). `hc.mjs shoot` + `hc.mjs ui` for the UI gate | §11 | New |

## Privacy controls (round 1 blocking defect 1)

1. **Vega cannot leave the device.** `vegaEmbed(el, spec, { actions: false })`, so the "Open in Vega Editor" postMessage path does not exist. Vega gets a custom `loader` whose `load()` and `sanitize()` throw on any URL; data reaches specs only as inline `values` from DuckDB.
2. **DuckDB cannot fetch.** `SET autoinstall_known_extensions=false; SET autoload_known_extensions=false;` and `custom_extension_repository` points at our own origin. `httpfs` is not shipped. Files reach DuckDB only through `registerFileHandle`.
3. **CSP on every document and worker script response** (`vercel.json` headers, applied to `/assets/*.js` worker files too): `default-src 'self'; connect-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; frame-src 'none'; form-action 'none'`.
4. **Same-origin is not a loophole.** The host serves static files only and there is no endpoint to receive data. The Playwright privacy test enforces this: every request from page **and worker** must be a `GET` to a path in the build's asset manifest (`dist/.vite/manifest.json` + precache list). Any other method, path or origin fails. The fixture's `note` column carries a canary (`ARTHUR_CANARY_7f3e`) that must appear in no request URL or body.

## Chart contract (round 1 blocking defect 2)

Vega-Lite only draws. DuckDB computes. Every chart is compiled from a framework-free worksheet definition into **(SQL, Vega-Lite spec, label set)**:

| Mark | DuckDB computes | Vega-Lite gets |
|---|---|---|
| bar, stacked bar, line, area, heatmap | `GROUP BY` + aggregate | aggregated rows |
| histogram | `floor(x / width)` bins over the full column; width from Freedman–Diaconis on exact quantiles | bin rows, `mark: bar` with `x`/`x2` |
| **box plot** | per group: `quantile_cont(x, [0.25, 0.5, 0.75])`, whiskers = min/max within 1.5·IQR, outliers beyond them capped at 500 per group (`count` of the rest returned) | **precomputed summaries, drawn as a layered `rule` + `bar` + `tick` + `point` spec**, following Vega-Lite's "box plot with pre-calculated summaries" example. Never the `boxplot` composite mark, which recomputes from its input |
| scatter | raw points, `USING SAMPLE reservoir(20000 ROWS) REPEATABLE (42)` when n > 20,000 | points |
| map | aggregate by geo key; bundled TopoJSON, no tile server | `geoshape` |
| table, crosstab | `PIVOT` / `GROUP BY` | not Vega: shadcn table |

**Labels the UI must show (§7.5, §8):** the aggregation ("Sum of value by category"), "Sample of 20,000 of 10,000,000 rows" whenever sampled, "N outliers not drawn" when capped, and "≈" on any approximate statistic. `SUMMARIZE`'s distinct count is approximate (HyperLogLog), so the profile shows "≈ distinct" and offers an exact `count(DISTINCT)` on demand.

## Design system rules for an app, not a marketing page

`docs/DESIGN.md` describes a marketing surface. Arthur applies it like this, and the UI judge enforces it:

- In-app controls use the 6 px `rounded.sm` radius and `button-*-sm` sizes. Pill CTAs appear only on the landing page and first-run empty states, never on the same screen as in-app buttons (DESIGN.md "Don't").
- **Text contrast fix:** `mute` `#888888` fails AA for small text (3.54:1 on white, 3.40:1 on canvas-soft, flagged by the UI judge's smoke test). It is never used for text under 18 px; secondary text uses `body` `#4d4d4d` (8.45:1).
- Geist Mono for field types, SQL, counts, column headers and step labels; tabular numerals in all tables.
- The mesh gradient appears only on the landing hero and the first-run empty state.
- The chart palette must come from DESIGN.md tokens and be colorblind-safe. This is its own climb (`chart-palette`), done before build step 3.

## First vertical slice (§11 step 1)

Create a project → pick a CSV → preview 100 rows with inferred types → see the estimated storage cost and confirm "Keep a local copy" → the worker streams it to OPFS and queries it as a DuckDB view (no second materialized table) → exact full-file profile → virtualized grid → one saved bar chart, "Sum of value by category" → close all tabs, go offline, reopen the installed app, rerun the query.

**Fixture (adopted from the rival, now built and verified):** `bench/gen-csv.mjs` writes `id,category,value,note` plus 10,000,000 rows of 100 bytes each.

```
$ node bench/gen-csv.mjs fixture-1gb.csv     # 3.75 s
1000000023 bytes, 10,000,000 rows, value: 100,000 nulls, min 1, max 99, sum 495,000,000
sum by category: 45,000,000 … 54,000,000 in steps of 1,000,000
```

Independent check of the written file (awk scan, not the generator's math): `rows 10000000 nulls 100000 min 1 max 99 sum 495000000 badlen 0`, with category sums 45,000,000 through 54,000,000. All match.

**Slice gates (Playwright, Chrome stable, 16 GB M-series Mac, three runs, record browser and OS versions):**

| # | Check | Pass |
|---|---|---|
| 1 | Preview after file pick | ≤ 5 s |
| 2 | Copy + full profile + bar chart | ≤ 90 s; profile values equal the fixture's expected values exactly |
| 3 | Responsiveness during copy and scan | p95 interaction-to-next-paint ≤ 100 ms (scripted clicks and typing during the run) |
| 4 | Memory | main-thread JS heap ≤ 250 MB; record peak renderer and worker memory |
| 5 | Deep jump | jump to row 9,999,000 renders ≤ 500 ms; returned `id`s equal 09999000… exactly, also after a sort and after a filter |
| 6 | Privacy | request allowlist + canary scan above, page and worker |
| 7 | Offline | after all tabs close: offline reopen, query reruns; precache manifest contains every worker, `.wasm` and extension file |
| 8 | Recovery | quota failure forced mid-copy leaves the prior project openable; deleting the OPFS copy shows Relink, not an empty chart |
| 9 | Source unchanged | SHA-256 of the picked file identical before and after |
| 10 | UI gate | every slice screen (empty, preview, copy dialog, profile, grid, chart, relink) ≥ 8 on all eight UI dimensions via `hc.mjs ui` |

If gate 2 or 3 fails at 1 GB, Arthur publishes the largest size that passes as its tested limit and shows it in the import dialog (§7.2, §13) rather than raising the promise.

## Risks

- WASM32 caps DuckDB at 4 GB. We query views over OPFS files rather than materializing; joins on two large tables may still hit the cap, so the join preview (§7.4) must show estimated memory.
- Extension files must match the DuckDB-Wasm build exactly. Pin both and assert in CI.
- The Vega bundle is large; it is lazy-loaded after the slice-1 screens.

## Evidence in this round

- `bench/gen-csv.mjs` exists, ran, and its output was verified independently (above).
- Package versions verified with `npm view` on 2026-12-04, including `@fontsource-variable/geist-mono` 5.3.0. DuckDB-Wasm unpacks to 149 MB, which motivates the explicit precache config.
- The UI judge pipeline ran live on a mock screen (min 4/10, blocked on contrast), which is the source of the `mute` contrast rule.
- No app code exists yet; slice gates 1–10 are how this decision is proven.
