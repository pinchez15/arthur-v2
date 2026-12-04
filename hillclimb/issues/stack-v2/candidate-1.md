# Candidate 1: hosted architecture, two compute paths

## One idea holds it together

**DuckDB on both paths.** Local mode runs DuckDB-Wasm in a Web Worker. Server mode runs native DuckDB (`@duckdb/node-api`) in a separate worker service. One TypeScript compiler (`lib/query/`) turns preparation steps and worksheet definitions into DuckDB SQL, so both paths execute the same SQL text. Parity is a test, not a hope (below).

## Layers

| Layer | Choice | PRD | Studio default |
|---|---|---|---|
| Web app + API | Next.js 16 App Router on Vercel, strict TS, pnpm (`ignore-scripts=true`) | §9 hosted app + API | Kept |
| Auth | Clerk for server-mode accounts. Local mode works signed out (Clerk middleware treats `/` and local-project routes as public). Dev and test use a `DevAuth` adapter behind the same `getUser()` interface, which refuses to load when `NODE_ENV=production` | §7.1 | Kept |
| Metadata DB | Supabase Postgres. Tables: `projects` (manifest jsonb + version for optimistic concurrency), `sources`, `uploads`, `jobs`, `usage`. **RLS on every table** by `auth.jwt()->>'sub'`. The API runs each request in a transaction with `set local role authenticated; set local request.jwt.claims = …`, so RLS applies to our own server code, not just to the browser. Dev/test run the same migrations on local Postgres with an `auth.jwt()` shim, so RLS is tested for real | §7.1, §9 | Kept |
| Object storage | Supabase Storage via its S3-compatible API, private bucket, key `u/<userId>/<sourceId>/original`. Dev/test: filesystem adapter behind the same `Storage` interface | §9 | Kept |
| Upload | Resumable multipart: `POST /api/uploads` records the consent (destination, size, retention shown), returns part URLs (presigned S3 in prod, our own route in dev). 8 MB parts PUT directly to storage, not through Vercel (4.5 MB body limit). The client keeps part ETags in IndexedDB so a reload resumes. `complete` verifies size + SHA-256 | §7.2, §9 | — |
| Server engine | Native DuckDB 2.0 in **`server/worker`**, a Node service in a container (Fly.io Machines, auto-stop when idle). Not Vercel functions: they cap memory, time and disk | §7.2, §9 | New |
| Jobs | Postgres job table (`SELECT … FOR UPDATE SKIP LOCKED`), polled by the worker. **Inngest dropped for data jobs**: the job has to run where the engine and the cached `.duckdb` file live, and Inngest would add a hop plus an account without removing the worker. Retries, attempt counts, a dead-letter state and heartbeats are columns | §7.2, §9 | Replaced, with reason |
| Ingest | Job `ingest`: DuckDB reads the original (CSV/TSV/Parquet/JSON natively; XLSX via the `excel` extension, pre-installed in the image) into `source.duckdb` (table `src`). The original object is never modified | §7.2, §7.3 | — |
| Query transport | API route → worker over HTTPS with a short-lived HMAC-signed claim `{userId, projectId, sourceIds, exp}`. Results are Arrow IPC, the same format the local worker returns | §9 | — |
| Local engine | DuckDB-Wasm 1.33 in a dedicated Web Worker. Import writes the file into an **OPFS-backed DuckDB database** (`opfs://<projectId>.duckdb`) as table `src_<id>`, so queries never need file access after import | §7.1, §7.2 | — |
| Charts | Vega-Lite 6 rendered in the browser for both modes (chart data is aggregated rows). The chart contract from `../stack-decision/SUPERSEDED.md` carries over: DuckDB computes, Vega draws; precomputed box plots; sampled scatter with a label; `ast: true`, `actions: false`, a URL-refusing loader | §7.5 | New |
| Export | Client-side: `view.toSVG()` and `view.toCanvas(scale)` for PNG at 1–4×, transparent or solid background, preset slide sizes, `ClipboardItem` copy, several charts in one action (one file each, or one ZIP via fflate), optional footer or `.txt` sidecar | §7.8 | New |
| PWA | Serwist (`@serwist/next`) precaches the shell, the DuckDB-Wasm bundle and fonts. Local projects reopen offline; server projects show "Needs a connection" | §7.1, §11 | New |
| UI | Tailwind 4 + shadcn/ui (Radix) restyled to DESIGN.md tokens, Motion 15, Geist self-hosted | — | Kept |
| Tests | Vitest (compiler, protocol, parity, sandbox, RLS), Playwright (e2e on both modes, offline, privacy, UI screenshots for the judge) | §11 | Kept |

## Server-side SQL isolation

User SQL from the §7.3 editor, calculated fields and filter values are untrusted.

1. **Shape check.** Only one read-only statement is accepted. The statement is serialized with DuckDB's `json_serialize_sql()`, which only accepts `SELECT`, so `COPY`, `ATTACH`, `INSTALL`, `SET`, `PRAGMA`, DDL, DML and multiple statements are refused before execution. Calculated fields are parsed by our own expression grammar and compiled to SQL; they never splice raw text.
2. **Engine lockdown, per query.** A pool of child processes. Each query: open an in-memory DuckDB, `ATTACH '<cache>/source.duckdb' (READ_ONLY)` for only the sources the signed claim lists, create the trusted step views, then `SET enable_external_access=false; SET autoload_known_extensions=false; SET autoinstall_known_extensions=false; SET allow_community_extensions=false; SET memory_limit='1GB'; SET threads=2; SET lock_configuration=true;` and run the user statement.
3. **Limits.** 30 s soft timeout (`interrupt()`), 45 s hard kill of the child process, result capped at 10,000 rows and 16 MB.
4. **Process boundary.** The worker container has no Postgres credentials beyond the jobs table role, no egress except storage, and runs as a non-root user with a read-only filesystem apart from the cache directory.
5. **Tests** (`server/worker/sandbox.test.ts`) must fail-then-pass on: `read_csv('/etc/passwd')`, `COPY … TO`, `ATTACH`, `INSTALL httpfs`, `LOAD`, `SET`, `PRAGMA`, `;`-chained statements, `read_parquet('https://…')`, reading another user's cache path, `getenv()`, a `range(1e12)` CPU bomb, and a memory bomb.

Local mode runs the same shape check and the same `enable_external_access=false` + `lock_configuration` after import, so the SQL editor can't make the browser fetch URLs.

## Parity

`lib/query` emits SQL only. `tests/parity.test.ts` runs every compiler fixture (each prep op, each chart type, filters, calculated fields) on native DuckDB and on DuckDB-Wasm's Node build inside Vitest, then compares the Arrow results cell by cell. DuckDB versions are pinned on both sides; a version mismatch fails CI.

## Deep paging (round 2 blocking defect 3 of the old climb)

Data lives in DuckDB tables on both paths, so the unsorted grid pages by `rowid` (`WHERE rowid BETWEEN a AND b`), which zone maps prune to a few row groups. A user sort or filter materializes once into a temp table, `CREATE TEMP TABLE v AS SELECT row_number() OVER (ORDER BY k, rowid) AS pos, …`, and then pages by `pos`. That has a one-time cost, shown as progress, and bounded pages afterwards. Ties break on `rowid`, so the order is stable.

## Data lifecycle and limits (proposed defaults for §14 Q3)

- Retention: server sources are deleted after 90 days without opening the project (warning at 75 days). User delete is immediate: storage objects, cache files and rows, verified by a deletion job and a test.
- Quotas per free account: 2 GB per file, 5 GB total, 60 query-minutes a day. They are configuration values, not code.
- **Rough cost (estimates to verify against current price pages):** storage about $0.02–0.03 per GB-month (S3-class object storage). Compute for a 2 vCPU / 4 GB machine that auto-stops runs about $0.03–0.06 per active hour. One 1 GB ingest takes about 1–2 minutes, so it costs cents.

## First vertical slice (§11 step 1)

1. Landing page and app shell; create a **local** project signed out; import the 1 GB fixture; profile; grid; one bar chart.
2. Sign in (DevAuth in tests); create a **server** project; consent dialog; resumable upload (killed and resumed at 50%); ingest job; the same profile and bar chart.

Checks: profile and chart values equal `bench/gen-csv.mjs` expectations exactly on both paths; the parity suite passes; the sandbox suite passes; the RLS test shows user B gets zero rows and a 404 for user A's project and source; the local privacy trace finds no non-allowlisted request and no canary; offline reopen of the local project works; every slice screen scores ≥ 8 on the UI judge.

## Evidence so far

- Native DuckDB runs here: `@duckdb/node-api` 2.0.1 returned `{ x: 42, v: 'v2.0.1' }` on this machine.
- Local Postgres binaries are present (`/usr/local/bin/postgres`), so RLS can be tested without Supabase. There is no Docker, so the Supabase CLI stack can't run locally; the Supabase and Clerk adapters are written against their documented APIs and verified only once keys exist.
- Fixture built and independently verified (see the superseded climb).
