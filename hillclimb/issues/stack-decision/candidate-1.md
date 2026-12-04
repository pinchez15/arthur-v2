# Candidate 1: Arthur MVP stack

## Decision

A static, client-only single-page app. No server code, no accounts. All analysis runs in a Web Worker on DuckDB-Wasm.

| Layer | Choice (version checked on npm 2026-12-04) | PRD | Studio default kept / dropped, and why |
|---|---|---|---|
| Package manager, language | pnpm, TypeScript strict | — | **Kept.** |
| App framework | React 19.3 + Vite 8.4 SPA | §9 "single-page web app" | **Dropped Next.js App Router.** Server components, route handlers and SSR have nothing to do: there is no backend (§9). Next's static export works, but fights Web Worker + WASM asset handling and adds a server mental model the PRD forbids. Vite handles `?worker` and `?url` WASM imports natively. |
| Auth | None | §3.2 "usable without an account", §4 | **Dropped Clerk.** |
| Database / storage | DuckDB-Wasm 1.33 for data; OPFS for data files; IndexedDB (idb-keyval 6.3) for the project manifest | §7.1, §7.2, §9 | **Dropped Supabase.** Data must not leave the browser (§1, §9 Security). |
| Background jobs | Dedicated Web Worker, RPC via Comlink 4.4 | §7.2 "Run import and analytics in a Web Worker" | **Dropped Inngest.** No server jobs exist. |
| Result exchange | Apache Arrow 21 IPC buffers, transferred (not copied) from worker | §9 | — |
| Offline shell | vite-plugin-pwa 2.0 (Workbox precache), WASM bundle and DuckDB extensions precached and self-hosted | §7.1 PWA, §9 | — |
| Charts | Vega-Lite 6.5 via vega-embed 7.4 | §7.5, §9 "chart specs independent of the UI framework" | New. A Vega-Lite spec is plain JSON, so it is stored in the manifest, rendered the same in worksheet, dashboard and story (§7.6), and exported to SVG/PNG client-side (§7.8). It covers all P0 marks: bar, stacked bar, line, area, scatter, histogram (bin), box plot, heatmap (rect), map (geoshape), plus table in our own grid. **Student lens:** its encoding model (`x`, `y`, `color`, `facet` + aggregate) maps almost one-to-one to ggplot2's `aes()` + geoms, which is what R students already learn (§8 progressive disclosure). |
| Aggregation | Always in DuckDB SQL; Vega-Lite only receives aggregated rows (≤ 10k marks) | §7.2, §7.5 explicit aggregation label | Keeps 1 GB data out of the main thread. The SQL behind each chart is inspectable (§7.3, §8). |
| Data grid | TanStack Table 9 + TanStack Virtual 3, windowed fetch (`LIMIT/OFFSET` per viewport page) from the worker | §7.3 "virtualize rows, avoid loading entire large tables" | New. |
| UI state | Zustand 5 for UI; project model as a versioned manifest validated by Zod 4 | §9 versioned manifest, §10 | New. Prep steps are an ordered list in the manifest, so undo/redo is list position, not snapshot copies (§7.3). |
| Project export/import | fflate 0.8 streaming ZIP | §7.1, §9 | New. |
| Dashboard / drag-drop | react-grid-layout 2.4 (snap grid), dnd-kit 6.3 (shelves) | §7.5, §7.6 | New. Introduced in build steps 3–4, not in the first slice. |
| Styling | Tailwind 4.3 + shadcn/ui | — | **Kept.** |
| Hosting | Any static host (Vercel static output is fine). Ship `Content-Security-Policy: connect-src 'self'` so the app physically cannot send data to other origins. | §9 Security, §8 "visible network access" | **Kept Vercel**, static only, no functions. |
| Tests | Vitest 5 (units, manifest migrations, SQL builders); Playwright 1.65 (e2e, offline, benchmarks) | §11 release gates | New. |

### File formats (§7.2)
- CSV/TSV, Parquet: DuckDB core (`read_csv`, `read_parquet`).
- JSON: DuckDB `json` extension, **self-hosted** and precached; set `custom_extension_repository` to our own origin so nothing is fetched from `extensions.duckdb.org` at runtime (that would break offline and leak usage).
- XLSX: DuckDB `excel` extension, self-hosted the same way. If it fails the type-inference preview on our fixtures, fall back to SheetJS in the worker. Decided by test in step 1, not now.

### Large-file strategy
1. The user picks a file; the worker calls `db.registerFileHandle(name, file, BROWSER_FILEREADER, true)`. DuckDB reads through the `File` blob in chunks; no full copy lands in JS memory.
2. Profile (§7.3) runs `SUMMARIZE` and a few aggregate queries directly over `read_csv(name)`.
3. "Copy into Arthur" (opt-in, §7.1 tradeoff dialog) writes the file to OPFS so the project can reopen without relinking. Quota is checked first with `navigator.storage.estimate()` and the result is shown to the user.
4. Non-cross-origin-isolated bundle (`duckdb-eh`) by default, so it runs everywhere; use the threaded bundle only if COOP/COEP headers are present and the benchmark shows a gain.

## First vertical slice (§11 step 1)

**Import a CSV → profile → virtualized grid**, with no network after first load.

Measurable checks, as Playwright tests in Chromium on an M-series laptop:
1. **Scale:** a generated 1 GB CSV (≈ 10M rows × 12 mixed columns, script in `bench/gen-csv.mjs`) imports and profiles with no main-thread long task over 200 ms (`PerformanceObserver('longtask')`). Main-thread `performance.memory.usedJSHeapSize` stays under 250 MB. Record wall-clock profile time as the first benchmark row (§12).
2. **Grid:** scrolling to row 9,000,000 renders in under 500 ms and holds fewer than 500 rows in DOM/JS.
3. **Privacy:** with CSP set and a Playwright request listener, zero requests to non-self origins during the whole run.
4. **Offline:** after first load, `context.setOffline(true)`, reload, and the app opens and re-profiles a file from OPFS.
5. **Unchanged source:** the source file's SHA-256 is the same before and after.

If check 1 fails at 1 GB, we record the largest size that passes and show it in the UI as the tested limit (§7.2, §13), rather than raising promises.

## Risks
- DuckDB-Wasm memory ceiling (4 GB wasm32) caps materialized tables. Mitigation: query over the registered file and OPFS rather than `CREATE TABLE` the full file.
- Self-hosting extensions must match the DuckDB-Wasm version exactly; pin both and test in CI.
- Vega-Lite bundle (~400 KB gz) is heavy; lazy-load it after the slice-1 screens.

## Evidence
- Versions above verified with `npm view <pkg> version` on 2026-12-04 (all 19 packages resolve).
- No code exists yet; the slice checks above are how this decision gets proven. This is a decision, not a fix.
