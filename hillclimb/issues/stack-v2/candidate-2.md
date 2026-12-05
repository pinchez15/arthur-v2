# Candidate 2: the rival's architecture, built and tested

Round 1 blocked my candidate on isolation, wake-up, ownership, parity and local recovery. I adopted the rival's core design (decision D9) and built server mode against it. This round says what each layer is, what exists in the repo, which test proves it, and what is still unverified, so the verdict can rest on evidence rather than claims.

## Layers (one choice each)

| Layer | Choice | Evidence in the repo |
|---|---|---|
| Web app + control API | Next.js 16 App Router on Vercel, strict TS, pnpm | `app/api/**` route handlers via `lib/server/route.ts` (auth, ApiError/Zod mapping) |
| Auth | Clerk (`proxy.ts` is a conditional `clerkMiddleware`). Dev auth (`ARTHUR_DEV_AUTH=1`) refuses production (D7) | `lib/server/auth.ts`, `app/sign-in/**`, `app/dev/sign-in/**` |
| Metadata DB | Supabase Postgres. Every request runs `asUser(uid)` under RLS. Only ingest publication runs as the service role | `db/migrations/0001…0002`; `lib/server/rls.test.ts` (another user sees, updates and deletes nothing) |
| Object storage + upload | Supabase Storage through its S3 API, private bucket, owner-prefixed keys. Multipart parts go straight to storage with server-issued, per-part, short-lived grants (hand-written SigV4 presign, checked against the AWS reference vector). Dev uses an fs adapter with HMAC part tokens behind the same `Storage` interface | `lib/server/storage.ts`, `lib/server/storage.test.ts` |
| Consent | The client must echo the destination, size, file name and retention it showed; the server rejects a mismatch, or consent older than 15 min. Quota is reserved atomically before any bytes move | `lib/server/flow.test.ts` ("refuses an upload whose consent doesn't match", "enforces the storage quota before any bytes move") |
| Server engine + host | Native DuckDB (`@duckdb/node-api`) in a Linux worker (EC2, D9). A trusted coordinator stages inputs into a per-job directory and runs parsing and SQL in a fresh, credential-free child | `lib/server/worker.ts`, `server/worker/sandbox.ts`, `server/worker/sandbox-child.ts` |
| Jobs + wake-up | Postgres job table with a lease (`FOR UPDATE SKIP LOCKED`, `lease_expires_at`, attempt cap 3). Completion dispatches an authenticated `POST /wake` to the worker (`ARTHUR_WORKER_WAKE_URL`), and the worker also polls. **Inngest Connect (D9) is not wired yet**: the HTTP wake is the interim path | `lib/server/dispatch.ts`, `server/worker/run.ts`, `server/worker/run.test.ts` (entry point loads under plain Node) |
| Query transport | Browser → API route → sandboxed query → rows (bounded: row cap and output-byte cap enforced outside DuckDB) | `app/api/projects/[id]/query/route.ts`; sandbox test "caps rows and output size" |
| Local engine | DuckDB-Wasm in a Web Worker on OPFS (`opfs://arthur_<project>.duckdb`), falling back to memory with a visible warning. A missing source is relinked: pick the same file again and the steps and charts reconnect | `lib/engine/browser/duckdb.ts`, `components/workspace/add-data-view.tsx` (`relinkSourceId`) |
| Charts / export | Vega-Lite in the browser for both modes. DuckDB computes every number. CSP-safe rendering (AST and interpreter, a URL-refusing loader). PNG/SVG at exact preset sizes | `lib/chart/*`, `lib/chart/export-size.test.ts` |

## Isolation of untrusted SQL and files (blocking defect 1)

Every statement from the browser counts as untrusted, compiled or not. Per job:

- **Fresh process, no credentials.** The child is spawned with an empty `env`, `cwd` set to the job directory and `--max-old-space-size` derived from the job's memory limit. The coordinator alone holds the storage and DB credentials; the child gets only staged copies (hard links) of the files it's authorised for. Attachments outside the job directory are refused before spawn.
- **Engine lockdown.** In ingest mode, `allowed_directories` is set to the job directory and the extension is loaded before `enable_external_access=false`, with the database pinned to a basename in the cwd. Query mode is read-only and in memory, with external access off and extensions locked.
- **Limits outside DuckDB.** The coordinator SIGKILLs at the deadline and caps output bytes and rows. DuckDB's memory limit is a second line of defence, not the only one.
- **On Linux**, `SANDBOX_WRAPPER="runsc --network=none do"` adds gVisor and cgroup CPU, memory and pids limits (D11). macOS dev cannot run gVisor, so this is **unverified here** and is the first check on the worker image.

Tests (`server/worker/sandbox.test.ts`), all passing:
- runs an allowed query against the attached read-only source
- engine lockdown blocks file access even when the shape check is bypassed
- the attached source is read-only
- refuses attachments outside the job directory
- kills a CPU bomb at the deadline
- caps rows and output size
- a memory bomb fails inside the limit
- parses a file inside the job dir
- refuses to read a file outside it

At the service layer, `flow.test.ts` sends `read_csv('/etc/passwd')` and gets a 400.

## Parity (blocking defect 2)

Round 1 found native v2.0.1 vs Wasm v1.5.4. Both are now pinned to **DuckDB core v1.5.4 (08e34c447b)**: `@duckdb/node-api` 1.5.4-r.1 and `@duckdb/duckdb-wasm` 1.33.1-dev57.0 (D10). `tests/parity.test.ts` checks the following:
- "both engines run the same DuckDB core" fails CI on drift.
- Pipeline parity: the same compiled step SQL gives the same rows in both engines.
- Chart parity on the benchmark fixture.
- Profile, distribution and cluster SQL match on the survey sample without extensions. (Cluster SQL was rewritten without JSON types after it diverged in the browser.)

Import options (types, null markers, delimiter, date format) are one `ImportOptions` object that both `importSql` paths take. Server projects now preview and configure the file in the browser with the same panel before upload, so a server import uses the student's confirmed options.

## Job lifecycle and publication (blocking defect 3)

- **Wake-up:** the upload-complete route dispatches with Next's `after()`, so the worker is woken by an authenticated request rather than waiting for a poll.
- **Leases:** a claim takes a 10-minute lease. Expired leases are re-claimable up to 3 attempts.
- **Publication:** the derived `.duckdb` is uploaded under a revisioned key. One transaction then marks the source ready, appends it to the manifest (taking the project row lock) and marks the job done.
- **Failure:** the job and source are marked failed with a message, and the project manifest is never touched. The original object is never modified.
- **Gap:** publication doesn't yet re-check the lease owner. A late attempt after a reclaim could republish the same source; it is idempotent because sources are keyed by id, but it isn't fenced. Fencing on `lease_owner` is the fix.

## Ownership and deletion (blocking defect 4)

- **Grants:** part grants are issued per upload, per part and per owner. Another user's grant request is a 404 (tested).
- **Queries:** a query resolves sources through RLS as the user before anything is staged. Another user's query is a 404 (tested).
- **Delete:** deleting a project removes its storage prefix and rows and recomputes the quota (tested: files gone, project gone).
- **Gap:** deletion while an upload or ingest is in flight is not yet tested.

## Local persistence (blocking defect 5)

- OPFS database per project, a saved manifest, and relinking when a source's stored copy is missing.
- **Gap:** quota-failure handling on OPFS and the offline PWA shell (Serwist) are not built yet.

## Cost (for limits; estimates to verify on the bill)

- **Storage:** Supabase Storage overage is about $0.021 per GB-month. With D6's 5 GB quota and a derived `.duckdb` roughly the size of the CSV, an active student costs about $0.21 a month at full quota.
- **Compute:** one c7g.xlarge-class worker (4 vCPU, 8 GB) runs about $0.15 an hour on demand. With D6's 60 query-minutes a day per user, one always-on worker serves many users, because queries take milliseconds (the browser flow measured 94–98 ms server-side for a grouped average on the survey sample).
- **Unmeasured:** 1 GB ingest time, which the M8 benchmark will measure.

## What I am asking the judge to decide

Whether the built design clears the round-1 blockers, given the stated gaps:
1. gVisor is unverified on Linux.
2. Inngest Connect is not wired; the HTTP wake stands in.
3. Publication is not fenced on the lease owner.
4. Deletion during in-flight uploads and ingest is untested.
5. OPFS quota failure and the PWA are not built.

Each gap is a scoped follow-up, not a redesign.
