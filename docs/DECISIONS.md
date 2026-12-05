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

## D18. Durable purge and attempt-scoped derived files

**Problem.** Deleting a server project removed its storage prefix exactly once. A crash after the row delete, or an ingest that uploaded after the sweep, left orphaned objects. Both ingest attempts also wrote the same derived key, so a fenced-out attempt couldn't clean up after itself.

**Decision.**
- An `AFTER DELETE` trigger on `projects` inserts a `purges` row in the same transaction. The prefix is computed in SQL; a test checks it equals `keys.project()`, including for odd owner ids.
- The delete route still removes the prefix at once, so quota returns immediately.
- The worker's `runPurges` re-sweeps each purge at most every 5 minutes. It marks the purge done once the purge is older than the ingest lease plus 1 minute: after that, no attempt that started before the delete can still write.
- Derived files live under `<source>/<jobId>-a<attempt>/`. An attempt that loses its lease removes its own folder.

**Evidence.** `lib/server/flow.test.ts`: "a delete queues a durable purge that also sweeps files written after it".

## D19. Server queries run on the worker

**Problem.** The query route ran the sandbox inside the web function, which has no OS isolation (stack-v2 round-2 blocker).

**Decision.**
- With `ARTHUR_WORKER_URL` set, the web tier authenticates the user and forwards `{uid, projectId, sql}` to the worker's `POST /query`, using the bearer `ARTHUR_WORKER_TOKEN`. The worker runs `runProjectQuery` as that user, so RLS and the sandbox still apply.
- Unauthorised callers get a bare 404.
- On Vercel without a worker URL, the route refuses (503) instead of running the sandbox in-process. Development and single-box installs still run it in-process.
- Ingest wake-ups go to `ARTHUR_WORKER_URL/wake`.
- The sandbox output cap is 4,000,000 bytes, below the hosted function's 4.5 MB response limit.

**Evidence.** `flow.test.ts`: "runs the query on the worker process when ARTHUR_WORKER_URL is set". The test spawns the real worker and checks ownership, the file-read refusal and the token gate.

## D20. Exact timestamp text in both engines

**Problem.** Arrow JS hands out timestamps as milliseconds, so the browser dropped microseconds and nanoseconds. node-api printed TIMESTAMPTZ in the host's local offset.

**Decision.**
- The browser converter reads the raw int64 values for every timestamp unit and formats them the way DuckDB does: trailing fractional zeros trimmed; `+00` for TIMESTAMPTZ; proleptic Gregorian dates, including years before 1000 and BC.
- Native connections run `SET TimeZone='UTC'`, and the node-api TIMESTAMPTZ display offset is set to 0.

**Evidence.** `lib/engine/temporal.test.ts` compares against native DuckDB, digit for digit, for s/ms/µs/ns, TIMESTAMPTZ and DATE.

## D21. Resumable uploads and scaled parts

**Decision.**
- The part size is the larger of the configured size and the size that fits the file in 9,000 parts (S3 allows 10,000).
- The client sends a content key: SHA-256 of the first and last MiB, the size and the mtime. Starting an upload of the same file into the same project, after fresh consent, continues the open upload.
- The server reports the parts storage already holds (`listParts`). The client skips them and says "Resuming: N of M parts were already uploaded". No second quota reservation is made.

**Evidence.** `flow.test.ts`: "resumes a pending upload of the same file…" and "scales the part size…".

## D22. Least-privilege database role and owner-bound storage keys

**Decision.**
- Every user request runs `SET LOCAL ROLE arthur_app` inside its transaction. RLS policies are scoped to the Clerk user id and attached to `arthur_app`. `authenticated` and `anon` have no grants, so the Supabase Data API can't reach user tables.
- Storage keys are built only by `keys.*`. Each segment passes through `safe()`. Project ids must match the `prj_` shape. The worker refuses (`assertOwnedKey`) any object key outside `u/<owner>/<project>/`.
- An ingest job reads only the upload bound to its owner, project and source with status `completed`.
- Each derived file is written under `<job>-a<attempt>`. A worker that loses its lease removes its own folder and can't overwrite the winner.
- In production the query sandbox refuses to run without the OS wrapper (`SANDBOX_WRAPPER`) unless `ARTHUR_ALLOW_UNWRAPPED_SANDBOX=1` is set on purpose.

**Evidence.** `rls.test.ts` (the Data API role is denied); `flow.test.ts` (forged ingest, project-id shape, lease loss); `sandbox.test.ts` (wrapper required).

## D23. Lifecycle sweeps and durable purges

**Decision.**
- Deleting a project or source writes a `purges` row in the same transaction (a BEFORE DELETE trigger). The worker removes the storage prefix, aborts listed multipart uploads and evicts cached copies. A purge is retried until it succeeds, so a crash never leaves orphans.
- Once a minute the worker:
  - gives up on jobs that failed 3 attempts;
  - expires open uploads past their deadline (it aborts the multipart, deletes the uploading source and recomputes the quota);
  - retires projects unopened for longer than `last_opened_at + retention_days`, the retention shown at consent (PRD §7.1);
  - evicts stale worker cache files.

**Evidence.** `flow.test.ts`: "durable purge", "lifecycle", "cache eviction".

## D24. Size-bound part grants, streamed derived files, quota counts what is stored

**Decision.**
- Each part grant is for an exact byte length. On S3, `content-length` is a signed header of the presigned URL. In development the HMAC token carries the size, and the dev endpoint refuses a part of any other length and leaves no partial file. A client can't use a grant to store more than it reserved.
- Derived databases are streamed to storage, never read into memory. Files up to 4 GiB go as one PUT; larger files go as a multipart upload in 256 MiB parts, aborted on failure.
- Quota counts the original plus the derived database. `public.storage_used(owner)` is the single definition, used at every recompute. Starting an upload reserves 2 × size as an estimate of the derived copy. Ingest replaces the estimate with the real `derived_size`. The consent screen applies the same 2 × rule and says so.

**Evidence.** `storage.test.ts`: "a part of the wrong length is refused…", "a presigned part URL signs its content-length"; `flow.test.ts`: reservation released on abort.

## D25. One native value converter; story points keep their filtered state; relink identity

**Decision.**
- `nativeCell` in `lib/engine/result.ts` is the only conversion from node-api values. NativeEngine and the sandbox child both use it.
- A story point saved from a sheet snapshots the sheet's filters ("saved filtered state", PRD §7.7). The point shows that state and lists its filters, whatever the sheet shows later.
- Every local file gets a relink identity. Files up to 256 MiB get a full SHA-256; larger files get the sampled content key from D21. A relink whose columns match but whose contents differ succeeds, with a warning that steps and charts now run on the new data.
- On open, tables in the browser database that the manifest doesn't name (left by a crashed import) are dropped.

**Evidence.** `sandbox.test.ts`: "returns exactly what NativeEngine returns, type by type"; `e2e/relink.spec.ts`.
