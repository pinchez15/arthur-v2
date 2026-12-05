# Candidate 5: round-4 blockers fixed in code, each with a test; D9 revised to match the build

The architecture is the one built since round 2, now recorded accurately in **D30**, which revises D9 and D16:
- orchestration is a Postgres job table plus an authenticated HTTP wake and polling (not Inngest);
- isolation is bubblewrap plus a systemd cgroup per job, proven at startup (not gVisor);
- the proposed pilot host is one EC2 m7g.xlarge in us-east-1;
- D30 gives a rough cost table per GB-month and per query-hour.

At commit `f6dbb41`, all 204 vitest tests pass, all 4 Playwright e2e specs pass against the production build, and `tsc --noEmit` is clean.

## 1. Sandbox boundary check (round-4 blocker 1)

- **Every probe reports a definite outcome.** Exit 10 means contained and exit 3 means escaped. A crash, a timeout or any other exit counts as *inconclusive* and fails the check, so a broken probe can't pass as containment. Only the memory probe also accepts a SIGKILL, which is what the cgroup does.
- **The false positive is gone.** The write probe targets a host path next to the job directory, not the sandbox's own private `/tmp`.
- **New probes:**
  - **Cache write and cache read.** The worker's derived-file cache must be neither writable nor listable.
  - **Positive smoke test.** A real `SELECT 42` job runs through the same wrapper and must return 42. A wrapper that "contains" everything by breaking everything fails.
- **Tests (`server/worker/sandbox.test.ts`):**
  - A pass-through wrapper fails on memory, the outside write and the cache read.
  - A containing stand-in wrapper passes with zero problems. It is a preload that refuses network, outside writes, cache access and over-limit allocation.
  - The same wrapper with queries broken fails on "a real query can't run".
- **The wrapper mounts exactly what the child needs.** These are read-only: the Node runtime, the app's `server/`, `lib/`, `node_modules/` and `package.json`, and system libraries. The job directory is the only writable host path. `/tmp` is a size-capped tmpfs. `.data`, the cache and storage are never mounted.
- **Aggregate scratch cap.** The coordinator measures every byte under the job directory, excluding staged inputs, once a second. It kills the job tree with `too_large` past `tempMb` (2× for ingest). `prlimit --fsize` still caps single files. Test: `jobBytes` excludes inputs and sums the rest.

## 2. Deletion and expiry (round-4 blocker 2)

- **Expiry is durable.** In one transaction, an expired upload's folder and multipart id become a purge row, and its source record is removed. The purge retries the abort until storage confirms it, the same path project deletion uses. There is no `.catch(() => {})`. Test: the housekeeping test asserts the expiry purge row and its multipart.
- **Creation race.**
  - If the project is deleted while storage creates the multipart, the `UPDATE … RETURNING` finds no row. The multipart is aborted and the call returns 404.
  - Independently, every purge calls `abortUploadsUnder(prefix)`, which asks storage itself (S3 `ListMultipartUploads?prefix=`, paginated), so an upload id that never reached the database is still aborted.
  - Test: "a purge aborts multipart uploads storage holds under the project, even ones Arthur never recorded".
- **Export publication is fenced.**
  - The purge row (intent) is written *before* the file is stored.
  - After storing, the project's existence is rechecked, and the link is signed only if it still exists. Otherwise the file is removed and the call returns 404.
- **The delete-during-query test is deterministic.** A test barrier (`testHooks.afterSandbox`) deletes the project after the sandbox returns rows and before the existence recheck. The test asserts the barrier ran and the query returned 404.

## 3. Quotas (round-4 blocker 3)

- **The derived size is reserved atomically.**
  - Ingest locks the account row (`FOR UPDATE`), sets the source's `derived_size` to the real file size, and checks `storage_used()` in the same transaction.
  - `storage_used` now counts an ingesting source as `size + greatest(size, derived_size)` (migration 0008), so concurrent imports queue on the lock and see each other's reservations.
- **A failed ingest keeps nothing.** The source is marked in error and its whole folder (original plus attempt files) gets a durable purge row, so usage matches what is stored.
- **Exports are inside the quota.** An export is refused (413) if current usage plus the file's size exceeds the quota, and it counts while its link is live.
- **Staging is cancellable.** Downloads take an `AbortSignal` (`AbortSignal.timeout(deadline)`). A slow staging download is cancelled at the deadline (504), its partial file is removed, and the deadline still covers the sandbox time that remains.
- The quota stays per account, as the consent screen states. Every project's sources sum into it.

## 4. Upload completion recovery (round-4 blocker 4)

`completeUpload` is retry-safe. If the object already exists in storage (a previous call completed the multipart and then crashed before recording the job), it skips listing and completing and records the job.

Test: "completing an upload is safe to retry after a crash between storage and the job record". It completes in storage first, then calls `completeUpload`, runs the ingest and expects `done`.

## 5. Story points and exports reproduce saved values (round-4 blocker 5)

- **A story point stores its chart result.** `snapshot.result` holds the compiled chart (spec and labels) and up to 5,000 values. It is captured when the point is added (from the sheet or the story menu) and when the student chooses "Use the sheet as it is now".
  - The point renders the saved result and never re-queries.
  - A later relink, preparation change or table drop can't change it. Its drift note says "This point still shows the numbers as saved."
  - Test: `lib/model/story.test.ts` "keep the saved numbers after the data behind the sheet changes". It runs against a real DuckDB engine, deletes rows and bumps the data version, and the saved values are unchanged.
- **Exports use what the sheet displayed.**
  - Every result the sheet shows is pinned for the current data version as it arrives.
  - `snapshotQuery` returns that pinned result, not one it fetched for itself.
  - The pin map is cleared when the data version changes.

## 6. Numeric parity, resume identity (round-4 items 4 and 6, fixed before this round's code)

- **Exact numbers.** Whole-number types (including `DECIMAL(p,0)`, mapped to BIGINT) become a number when safe, otherwise an exact digit string, in both engines. Tests: "exact numbers on both paths", including 9007199254740993.
- **Resume identity is the full content.** The file key is SHA-256 over every 8 MiB chunk digest plus the size. It is matched client-side against the project's open uploads, so no file metadata is sent before consent.

## 7. Hosted decision (round-4 item 7)

D30 resolves the contradiction:
- what is built is what is recorded;
- the Inngest-as-wake-transport alternative is noted;
- gVisor is optional under bwrap;
- the pilot host is EC2 m7g.xlarge (4 query slots).

**Rough costs (from list prices, to verify on the first bill):**
- the worker is about $120 a month, plus about $8 for disk;
- storage is about $0.04 per uploaded GB-month (original plus processed copy) beyond Supabase Pro's included 100 GB;
- staging is about $0.09 per cold GB;
- query time is about $0.04 per query-hour at full use, or $0.16 at 25% use.

## Still open, stated rather than claimed

These gates are run once on the pilot host before launch; the code paths are built and tested locally:
1. `pnpm worker --check-sandbox` on Linux with the checked-in wrapper, which must report zero problems;
2. the RLS and flow suites against hosted Supabase with two accounts;
3. a real interrupted upload of more than 1 GiB against the S3 endpoint.

Nate may still reverse D30 (Inngest, gVisor, host). The code doesn't depend on that choice beyond the wake transport.
