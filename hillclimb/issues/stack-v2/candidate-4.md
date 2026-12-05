# Candidate 4: round-3 blockers fixed in code, each with a test

The architecture is unchanged from candidates 2 and 3 (D9). This round answers each of round 3's seven blocking defects with a code change and a test. Then it states plainly what still needs a Linux host, the hosted Supabase project or Nate's decision.

At commit `c21ca9f`, all 191 vitest tests pass, all 4 Playwright e2e specs pass against the production build, and `tsc --noEmit` is clean. New decisions are D26–D29 in `docs/DECISIONS.md`.

## 1. OS isolation and resource controls (round-3 blocker 1)

- **The boundary is checked in, not assumed.** `server/worker/sandbox-wrapper.sh` wraps every job. Its controls apply to the whole process tree:
  - `systemd-run --scope`: MemoryMax with no swap, TasksMax and CPUQuota;
  - `bwrap --unshare-all`: no network or other namespaces; the filesystem is read-only except the job directory, `/tmp` is private, and the job dies with its parent;
  - `prlimit`: file-size cap for scratch, CPU-seconds cap, no core dumps;
  - the job runs as the unprivileged `arthur-sandbox` user.
  - The launcher passes only the limits (`ARTHUR_SB_*`). The child deletes them on start and still reports zero environment keys.
- **The worker refuses to start unless the boundary holds.** In production, `run.ts` runs `checkSandboxBoundary()` before taking any job. Three sentinels run through the configured wrapper:
  - network reach to 1.1.1.1:443;
  - allocating and touching 3× the memory limit;
  - writing outside the job directory.
  If any escapes, the worker exits with code 2. `pnpm worker --check-sandbox` is the same check as a deploy gate.
  - Test: `sandbox.test.ts` "the startup boundary check fails a wrapper that contains nothing". It uses a pass-through wrapper, and the check reports the memory and filesystem escapes.
- **No production override.** With `NODE_ENV=production`, `requiresWrapper()` is always true and `ARTHUR_ALLOW_UNWRAPPED_SANDBOX` is ignored. Test: "a production worker can't opt out of the wrapper".
- **Process-tree kill.** The child is spawned detached, in its own process group. The deadline, output cap and abort signal all kill `-pgid`.
- **The memory test can't pass on a generic crash.** An external SIGKILL is reported as `killed`; any other exit is `crashed`, with no memory hint. The test accepts only `killed` or DuckDB's own OOM error text.
- **Ingest never runs on the web host in production.** Without a worker URL, `dispatchIngest` leaves the job queued for the polling worker instead of running it in-process.

## 2. Deletion, retention and late results (round-3 blocker 2)

- **Multipart aborts are retried until confirmed.**
  - S3 `abortMultipart` throws on any failure except 404/NoSuchUpload.
  - Every purge run retries the aborts still pending and keeps only those in the row.
  - The purge isn't marked done while any remain.
- **The settle window covers the longest ingest.** A purge keeps sweeping the prefix for 30 minutes (`INGEST_DEADLINE_MS`) plus a lease plus a minute.
- **A running ingest can't outlive its lease.**
  - The heartbeat renews the lease every 2.5 minutes, fenced on owner, attempt and an unexpired lease.
  - If renewal fails (reclaimed, or the project was deleted), the sandbox is aborted and nothing is published.
  - Publication and failure are both fenced on `attempt`.
  - A failed attempt removes the file it uploaded.
- **Queries re-check before returning.** After the sandbox finishes, the query confirms the project still exists. Otherwise it returns 404 and no rows. Test: "a query on a project deleted while it runs returns no rows" uses a three-way self-join so the delete lands mid-query.

## 3. Resume near quota (round-3 blocker 3)

- **The reservation carries over.** `planUpload` takes the file's name and content key. If an open upload of that file exists, it returns `resuming: true` and `fits` ignores the second reservation. The consent screen says "Already set aside: this continues the upload you started" and shows "Resume upload".
- **Storage is the only record of progress.** The client no longer merges local markers. The server returns only parts storage holds at exactly their expected length (`expectedPartSize`).
- **ListParts is paginated** (`part-number-marker` / `NextPartNumberMarker`), so more than 1,000 parts are listed correctly.
- Test: "resume near the quota: the reservation carries over, and only exact-length parts count". It uses two real parts, one of them a short part written outside a grant, and asserts that a fresh upload of that size would not fit while the resume does.

## 4. Quotas and concurrent work (round-3 blocker 4)

- **The derived size is checked before it is stored.** The real `source.duckdb` size plus the original plus every other source's usage must fit the quota, or the job fails with "doesn't fit" and nothing is uploaded. Test: "refuses to store a processed copy that doesn't fit the quota, and keeps nothing".
- **Atomic query admission happens before any staging.**
  - A per-worker slot cap (CPU count) and a per-user cap (2) return 429.
  - The full deadline is reserved against today's query time in one conditional `UPDATE`, then settled to the time actually used.
  - Tests: "admits queries atomically: concurrent requests can't share the last of today's query time" and "caps concurrent queries per user on a worker".
- **Staging counts against the deadline.** The sandbox gets the time that's left.
- The quota stays per account, as the consent screen states. A project can't exceed it, because every project's sources sum into it.

## 5. Saved story states and exports (round-3 blocker 5)

- **Story points pin a full snapshot.** Every new point stores the worksheet (encodings, filters including an empty list, formatting), every dataset's steps and calculated fields, and source versions and hashes. This applies whether the point is added from the story's Add menu or from the sheet.
  - The point renders from the snapshot through `useChart(..., pinned)`.
  - When the sheet or its preparation changes, the card says so and offers "Use the sheet as it is now".
  - When a relink brings different contents, it says the numbers now use the new data. The same file relinked doesn't count as a change.
  - Test: `lib/model/story.test.ts`.
- **Exports draw a pinned snapshot.** `snapshotQuery` pins the result the preview used for the current data version, so the screen cache's LRU eviction can't cause a rerun. Each `ExportRecord` stores `resultHash`, the hash of the exact values drawn. Test: `lib/client/snapshot.test.ts` uses an engine whose answer changes on every run.

## 6. Crash-safe relink (round-3 blocker 6)

- **New relink order:**
  1. Import into a new versioned table.
  2. Run the column check (refuse and drop on a mismatch).
  3. Check content identity. Different contents open a confirmation dialog, with the import kept so confirming doesn't read the file again.
  4. Switch the manifest to the new table and await the save (`saveNow()`).
  5. Drop the old table.
- A crash at any step leaves the saved manifest naming a table that holds its own data. Tables the manifest doesn't name are dropped on open.
- Tests in `e2e/relink.spec.ts`:
  - "a crash between importing a relinked file and saving the project keeps the saved data" checkpoints a relink table, reloads before the manifest switch, and asserts the original data and a single table;
  - "relinking a different file with the same columns asks first" covers backing out (nothing kept) and confirming (334 rows adopted);
  - the original mismatch test still passes.

## 7. Export gaps (round-3 blocker 7)

- **Server CSV/Parquet export exists.** `POST /api/projects/[id]/export` goes to the worker's `/export` (or runs in-process in development). The compiled query runs in the sandbox in `export` mode, writing only inside the job directory. The file is stored under `u/<owner>/<project>/exports/` and returned as a 15-minute download link: presigned GET with a content-disposition on S3, an HMAC token in development. A purge row removes it after the link expires.
  - Test: "exports a server table as CSV and Parquet through the sandbox, behind an expiring link". It checks the CSV header and first row, the Parquet magic bytes, another user (404), a file-reading query (400) and a tampered link.
- **Transparent background.** The chart export settings have Background: White / Transparent. The option runs through the Vega config, the PNG footer, the SVG footer and the table SVG. The preview shows it on a checkerboard. Test: "paints no background under a transparent table or footer, and white otherwise".

## Also since round 3

- The 1 GB local benchmark is unchanged and still passes (`bench/results/2026-12-04-1gb-local.md`).
- The grid scrolls in 500,000-row windows with "Go to row", because one scroll range can't hold 10M rows.

## Still open, stated rather than claimed

1. **Linux and hosted gates.** These are run once on the pilot host before launch:
   - `pnpm worker --check-sandbox` with the checked-in wrapper;
   - the RLS and flow suites against hosted Supabase with two accounts;
   - a real interrupted upload of a file over 1 GiB against the S3 endpoint.
   The code paths are built and tested locally; these runs prove the deployment.
2. **Inngest Connect versus HTTP wake.** The studio default and D9 name Inngest. The tested path is an authenticated HTTP wake plus polling, which needs no extra service. Choosing between them, or revising D9, is Nate's decision, so it is not made here.
3. **Pilot host, region and cost.** The proposal for Nate: one EC2 instance in us-east-1, next to the Supabase US region (gVisor/bwrap, 4 vCPU / 16 GB, so 4 query slots). Prices still need to be filled in from the actual bill. This is an open item for him, not a decided design choice.
