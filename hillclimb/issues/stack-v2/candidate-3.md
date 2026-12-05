# Candidate 3: round-2 blockers closed in code, with tests and a measured 1 GB run

The architecture from candidate 2 is unchanged (decision D9): Next.js and Supabase as the control plane, plus a Linux worker that runs native DuckDB in a fresh child per job. This round fixes each of round 2's six blocking defects in the repo. Every claim names its test. A short list of things this machine can't verify comes last, so the verdict can weigh them separately.

All suites pass at commit `7558b38`: 178 vitest tests, both Playwright e2e specs, and `tsc --noEmit`.

## 1. OS isolation of untrusted SQL (round-2 blocker 1)

- **The web host never runs DuckDB in hosted deployments.**
  - `lib/server/query.ts` forwards every query to the worker's `POST /query` (`ARTHUR_WORKER_URL`, bearer token).
  - On Vercel with no worker configured, the route returns 503 instead of falling back in-process.
  - Ingest goes to the same worker, so queries and ingest share one host.
  - Tests: `flow.test.ts` "runs the query on the worker process when ARTHUR_WORKER_URL is set" spawns the real worker and checks ownership, the file-read refusal and the token gate.
- **The sandbox fails closed.**
  - With `NODE_ENV=production` (or `ARTHUR_REQUIRE_SANDBOX_WRAPPER=1`), `sandbox.ts` refuses to spawn unless `SANDBOX_WRAPPER` is set, for example `runsc --network=none do`.
  - The only escape is an explicit `ARTHUR_ALLOW_UNWRAPPED_SANDBOX=1`.
  - Test: `sandbox.test.ts` "refuses to run without the OS wrapper when one is required".
- **The memory test exercises memory now.**
  - The round-2 test used a table function the guard rejects. The new test uses a recursive CTE, which passes the SQL guard, so it actually exhausts memory.
  - The test asserts that the job was stopped by a limit and that the guard did not refuse it.
- **Output cap.** 4,000,000 bytes, below the hosted 4.5 MB response limit. Grid pages are 200 rows (`LIMIT/OFFSET`), so no screen needs a large response.

## 2. Ownership of privileged storage operations (round-2 blocker 2)

Decision D22, migration `0005_app_role`.

- **No Data API access.** User requests run `SET LOCAL ROLE arthur_app`. `authenticated` and `anon` have no grants on user tables, so the Supabase Data API can't write object references or job payloads. Test: `rls.test.ts`.
- **Owner-bound lookups.**
  - Ingest finds its upload only by owner, project, source and status `completed`.
  - Every key the worker touches passes `assertOwnedKey(owner, project)` (prefix `u/<owner>/<project>/`).
  - Each key segment goes through `safe()`.
  - Project ids must match `^prj_[a-z0-9]{6,40}$` at creation.
  - Tests: `flow.test.ts` "forged ingest", "project-id shape".

## 3. Retries, deletion and retention (round-2 blocker 3)

Decision D23, migrations `0003_purges` and `0006_retention`.

- **Attempt-specific outputs.**
  - The derived key is `…/<job>-a<attempt>/source.duckdb`.
  - Publication is fenced on `lease_owner = me AND lease_expires_at > now()`.
  - A worker that loses its lease deletes only its own attempt folder.
  - Jobs at their third failed attempt are reaped to `failed`.
- **Durable purge.**
  - A BEFORE DELETE trigger writes a `purges` row (prefix, multipart ids, source ids) in the same transaction as the delete.
  - The worker aborts multiparts, removes the prefix and evicts cached copies, and retries until it succeeds.
  - Tests: "a project deleted while its upload is queued publishes nothing" and "a delete queues a durable purge that also sweeps files written after it". The fence covers a delete during an in-flight attempt: publication needs a live lease on a source that still exists.
- **Retention is enforced.** Once a minute the worker:
  - expires stale uploads: it aborts the multipart, deletes the uploading source and recomputes the quota;
  - retires projects past `last_opened_at + retention_days`, the figure shown at consent;
  - evicts stale cache files.
  - Tests: `flow.test.ts` "durable purge", "lifecycle", "cache eviction".

## 4. Large-file resume and resources (round-2 blocker 4)

Decisions D21 and D24, migrations `0004_upload_resume` and `0007_derived_usage`.

- **Resume.**
  - The client sends a content key (SHA-256 of the first and last MiB, plus the size and mtime).
  - Starting the same file into the same project after a reload, with fresh consent, continues the open upload.
  - The server reconciles against storage (`listParts`) and returns `partsDone`. The UI says "Resuming: N of M parts were already uploaded".
  - Part size scales so a file fits in 9,000 parts.
  - Tests: `flow.test.ts` "resumes a pending upload…", "scales the part size…".
- **Exact part sizes.**
  - On S3, the grant is a presigned URL whose signed headers include `content-length`, so storage rejects any other length.
  - In development, the HMAC token carries the size. The dev endpoint refuses a wrong-length part and leaves no partial file.
  - Tests: `storage.test.ts` "a part of the wrong length is refused and leaves nothing behind", "a presigned part URL signs its content-length". The SigV4 code still passes the AWS reference vector.
- **Streamed derived files.**
  - The worker streams the derived database to storage with no `readFile`: one PUT up to 4 GiB, otherwise 256 MiB multipart parts, aborted on failure.
  - The fs adapter streams too.
- **Quota counts what is stored.**
  - `public.storage_used(owner)` sums the original plus `derived_size`, and is the single definition at every recompute.
  - Starting an upload reserves 2 × size atomically. Ingest replaces the estimate with the real derived size.
  - The consent screen shows "About 2 × size: the file plus the processed copy Arthur queries" and blocks when that doesn't fit.

## 5. Parity and saved evidence (round-2 blocker 5)

Decisions D20 and D25.

- **Timestamps.**
  - The browser converter reads raw int64 values for s/ms/µs/ns and TIMESTAMPTZ, and prints them exactly as DuckDB does.
  - Native connections run in UTC with the node-api display offset at 0.
  - Test: `lib/engine/temporal.test.ts` compares digit for digit with native DuckDB, including years before 1000 and BC.
- **One converter per side, the production ones.**
  - The parity suite (`tests/parity.test.ts`) runs the Wasm engine through `lib/engine/arrow.ts`'s `arrowToResult`, the browser's converter.
  - Native values go through `nativeCell` (`lib/engine/result.ts`), which NativeEngine and the sandbox child now share.
  - Test: `sandbox.test.ts` "returns exactly what NativeEngine returns, type by type" covers TIMESTAMP, TIMESTAMP_NS, TIMESTAMPTZ, an ancient DATE, DECIMAL, HUGEINT, BIGINT, NULL, text and boolean.
- **Story points keep their saved filtered state** (PRD §7.7). Adding a point from a sheet snapshots the sheet's filters. The point renders that state and prints "Saved with filters: …" whatever the sheet shows later.
- **Export draws the displayed result.** `snapshotQuery` reads the result the sheet rendered from the same cache (same SQL, same data version) instead of rerunning the query. Only a cache miss runs it.

## 6. Offline shell and safe source recovery (round-2 blocker 6)

Decisions D17 and D25.

- **Offline shell.** The service worker precaches the shell pages (`/`, `/projects`, `/p/_shell`) at install. The hashed build assets and the vendored DuckDB-Wasm bundles are cached on first use, cache-first. A project opened once on a device therefore reopens offline. `e2e/local-offline-privacy.spec.ts`:
  - opens a local project;
  - asserts that no request went to another origin and none carried a body over 512 bytes;
  - goes offline, reloads, and queries the data from OPFS.
- **Persistence.**
  - The OPFS database is seeded from a vendored empty `.duckdb`, attached under plain names, and checkpointed.
  - Before each import, `navigator.storage.persist()` is requested and the space is checked (size × 1.3 against free quota).
  - A quota error gives a specific out-of-room message.
- **Staged relink.**
  - The new file imports into `<table>__relink`.
  - `relinkProblem` refuses missing columns or changed types and drops the staging table, so nothing is replaced.
  - Only a matching file is swapped in, by a transactional `DROP; ALTER RENAME; CHECKPOINT`.
  - Every file has an identity: a full SHA-256 up to 256 MiB, and a sampled content key above that.
  - Same columns with different content is allowed but warned about: "Your steps and charts now use the new data".
  - On open, tables the manifest doesn't name (left by a crashed import) are dropped.
  - Tests: `lib/client/relink.test.ts`, and `e2e/relink.spec.ts`, which clears the table, refuses a mismatched file, relinks the right one and checks that it survives a reload.

## Measured: the 1 GB local launch target (PRD §8)

`bench/run-1gb.mjs` drives the real production build in system Chrome. Results are in `bench/results/2026-12-04-1gb-local.md`.

| Measure | Result |
|---|---|
| 1,000,000,023-byte CSV, 10M rows: import → profile | 9.3 s |
| Main-thread long tasks during import | 0 |
| 200-row page at row 9,999,800 | 21 ms |
| `GROUP BY` with count and avg | 136 ms (values match the generator's spec) |
| "Go to row 10,000,000" in the UI | 1.3 s |
| Reload and reopen from OPFS | 0.09 s |
| Requests carrying the canary row, or to another origin | none |

The run found a real defect, now fixed. Chrome caps element height near 33.5M px, so a 10M-row virtual list couldn't scroll past about row 1.1M. The grid now scrolls in 500,000-row windows, with Previous/Next and "Go to row". Its page cache is capped at 12 pages, so memory stays flat however far you scroll.

## Not verifiable on this machine (stated, not claimed)

1. **gVisor and cgroups.** The wrapper is required in production, but it can't run on macOS. The first check on the worker image is the sandbox suite under `runsc --network=none`, asserting that the memory and network probes are stopped by the wrapper.
2. **Hosted Supabase with two real accounts.** RLS and role tests run against local Postgres with the same migrations. They need one run against the hosted project before launch.
3. **Server-mode resume of a file over 1 GiB against real S3.** The resume logic is tested end to end with the fs adapter. The signed content-length is tested at the signature level, not against a live bucket.
4. **Inngest Connect** is still not wired. The authenticated HTTP wake plus polling is the job path. Both are tested.

## What I am asking the judge to decide

Whether the six round-2 blockers are closed by the code and tests cited, and whether the four items above are acceptable as pre-launch deployment checks rather than design gaps.
