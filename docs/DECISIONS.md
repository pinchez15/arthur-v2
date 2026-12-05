# Decisions log

Decisions taken while building without Nate. Each one names the PRD gap it fills, so it can be reversed.

| # | Date | Decision | Why | PRD |
|---|---|---|---|---|
| D1 | 2026-12-04 | Server-side untrusted-input rules stay in force: user SQL, formulas and files never run with server privileges | The update dropped this line from §9 just as a server appeared | §9 gap |
| D2 | 2026-12-04 | Guided assignment workflow = a step rail beside the workbench (Add data → Check data → Clean → Choose a chart → Explain → Export), not a separate wizard. Explanations are templated from the chart spec, never AI-written | §5 names the need; §7 has no spec; §9 keeps AI off | §5, §11 gap |
| D3 | 2026-12-04 | Offline reopen is P0 for local projects only | §7.1 and §11 require it; §9 calls the PWA optional | §7.1 vs §9 |
| D4 | 2026-12-04 | Cross-filter happens in a worksheet group's compare view | Dashboards are deferred, but §7.5 still needs related charts | §7.5, §7.6 |
| D5 | 2026-12-04 | Local copy: ask once per file, default on below 500 MB | §14 Q5 | §14 |
| D6 | 2026-12-04 | Server limits default to 2 GB per file, 5 GB per account, 60 query-minutes a day, and 90-day inactivity retention. All are config | §14 Q3 | §14 |
| D7 | 2026-12-04 | No Docker on the build machine, so dev and test use local Postgres with an `auth.jwt()` shim plus a filesystem storage adapter. Clerk, Supabase Storage and the hosted worker are verified only once keys exist | Environment | — |
| D8 | 2026-12-04 | Sample datasets are generated or public-domain (Palmer Penguins, CC0) and bundled, so local mode works offline | §11 gate | §11 gap |
| D9 | 2026-12-04 | Architecture adopts the Codex rival's core (stack-v2 round 1): Vercel (web + control API), Clerk, Supabase Postgres (RLS) + Storage (presigned S3 multipart, server-issued part grants), Inngest Connect for dispatch and wake-up, a native-DuckDB worker on Linux (EC2) where a trusted coordinator stages inputs and runs parsing + SQL in a fresh networkless gVisor sandbox with cgroup limits | My candidate-1 scored 48 and was blocked on isolation, wake-up and ownership; the rival's design covers all three | §7.1, §7.2, §9 |
| D10 | 2026-12-04 | Both engines are pinned to DuckDB core v1.5.4 (08e34c447b): `@duckdb/duckdb-wasm` 1.33.1-dev57.0 and `@duckdb/node-api` 1.5.4-r.1. A version probe test fails CI if they drift | Parity of local and server results | §7.5, §11 |
| D11 | 2026-12-04 | On macOS dev the sandbox is a credential-free child process (empty env, job-dir cwd, DuckDB `allowed_directories` + lockdown, deadline kill). gVisor/cgroups apply only on the Linux worker image and are verified there | gVisor is Linux-only | §9 |
| D12 | 2026-12-05 | Chart palette is the validated dataviz reference instance (adjacent CVD ΔE ≥ 11.8). Four hues are under 3:1 on white, so every chart has a non-colour path to its values: "Show the numbers" (sheet and story), optional direct labels, and legends. The palette lives in `lib/design/tokens.ts`, mirrored as `--color-chart-*` and tested for drift | Colour-safe charts without a brand palette in DESIGN.md | §7.5, §8 |
| D13 | 2026-12-05 | Chart-facing text uses plain names derived from column names ("hours_studied" → "Hours studied", "_pct" → "(%)"); shelves, SQL and method notes keep the real names; typed titles are never changed. Summaries report rows per group and blank values left out | Students' charts go into reports; the UI judge flagged raw identifiers | §7.5, §7.8, §8 |
| D14 | 2026-12-05 | Exported images are exactly the chosen preset; text scales with width (2× on a 1600 px slide) so it reads when the image is shrunk onto a slide or page | Exports were legible only at 100% | §7.8 |
| D15 | 2026-12-05 | Server projects preview and configure files in the browser (in-memory DuckDB-Wasm, nothing stored) before the consent step, so server imports use the same options as local ones | Server imports had no type/blank-marker control | §7.1, §7.2 |
| D16 | 2026-12-05 | Until Inngest Connect is wired (D9), ingest is dispatched by an authenticated HTTP wake plus polling. Publication is fenced on the job lease and the source's existence | Scale-to-zero wake-up; late attempts must not publish | §9 |

## D17. Local projects attach a seeded OPFS database

**Problem.** DuckDB-Wasm binds an OPFS database file on open only when the file is already non-empty. Inside `ATTACH` it also rewrites `opfs://` paths, so a registered name never matches. A new local project's database therefore lived in memory ("Buffering missing file"), and its data was lost on reload. That broke PRD §7.1 ("reopens offline").

**Decision.**
- The engine opens in memory.
- It seeds a new project's OPFS file with a valid empty database. `scripts/vendor-duckdb.mjs` builds that file with the same core (v1.5.4) and serves it from `/duckdb/empty.duckdb`, where the service worker caches it.
- It registers the `.duckdb` and `.wal` OPFS handles under plain names, then runs `ATTACH … AS project; USE project`.
- `CHECKPOINT project` runs after every write.
- If OPFS is unavailable (for example, the project is open in another tab), the engine falls back to memory and shows the existing visible warning.

**Evidence.**
- The close-and-reopen check finds the table again, with a 536 KB file on OPFS.
- `e2e/local-offline-privacy.spec.ts` passes.
