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
