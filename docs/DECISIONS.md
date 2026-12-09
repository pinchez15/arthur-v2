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
| D9 | 2026-12-04 | *(Superseded by D31: server work runs in Vercel functions.)* Architecture adopts the Codex rival's core (stack-v2 round 1): Vercel (web + control API), Clerk, Supabase Postgres (RLS) + Storage (presigned S3 multipart, server-issued part grants), Inngest Connect for dispatch and wake-up, a native-DuckDB worker on Linux (EC2) where a trusted coordinator stages inputs and runs parsing + SQL in a fresh networkless gVisor sandbox with cgroup limits | My candidate-1 scored 48 and was blocked on isolation, wake-up and ownership; the rival's design covers all three | §7.1, §7.2, §9 |
| D10 | 2026-12-04 | Both engines are pinned to DuckDB core v1.5.4 (08e34c447b): `@duckdb/duckdb-wasm` 1.33.1-dev57.0 and `@duckdb/node-api` 1.5.4-r.1. A version probe test fails CI if they drift | Parity of local and server results | §7.5, §11 |
| D11 | 2026-12-04 | On macOS dev the sandbox is a credential-free child process (empty env, job-dir cwd, DuckDB `allowed_directories` + lockdown, deadline kill). gVisor/cgroups apply only on the Linux worker image and are verified there | gVisor is Linux-only | §9 |
| D12 | 2026-12-05 | Chart palette is the validated dataviz reference instance (adjacent CVD ΔE ≥ 11.8). Four hues are under 3:1 on white, so every chart has a non-colour path to its values: "Show the numbers" (sheet and story), optional direct labels, and legends. The palette lives in `lib/design/tokens.ts`, mirrored as `--color-chart-*` and tested for drift | Colour-safe charts without a brand palette in DESIGN.md | §7.5, §8 |
| D13 | 2026-12-05 | Chart-facing text uses plain names derived from column names ("hours_studied" → "Hours studied", "_pct" → "(%)"); shelves, SQL and method notes keep the real names; typed titles are never changed. Summaries report rows per group and blank values left out | Students' charts go into reports; the UI judge flagged raw identifiers | §7.5, §7.8, §8 |
| D14 | 2026-12-05 | Exported images are exactly the chosen preset; text scales with width (2× on a 1600 px slide) so it reads when the image is shrunk onto a slide or page | Exports were legible only at 100% | §7.8 |
| D15 | 2026-12-05 | Server projects preview and configure files in the browser (in-memory DuckDB-Wasm, nothing stored) before the consent step, so server imports use the same options as local ones | Server imports had no type/blank-marker control | §7.1, §7.2 |
| D16 | 2026-12-05 | *(Superseded by D30: this is the chosen path, not an interim one.)* Until Inngest Connect is wired (D9), ingest is dispatched by an authenticated HTTP wake plus polling. Publication is fenced on the job lease and the source's existence | Scale-to-zero wake-up; late attempts must not publish | §9 |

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
- With `TRUEFIELD_WORKER_URL` set, the web tier authenticates the user and forwards `{uid, projectId, sql}` to the worker's `POST /query`, using the bearer `TRUEFIELD_WORKER_TOKEN`. The worker runs `runProjectQuery` as that user, so RLS and the sandbox still apply.
- Unauthorised callers get a bare 404.
- On Vercel without a worker URL, the route refuses (503) instead of running the sandbox in-process. Development and single-box installs still run it in-process.
- Ingest wake-ups go to `TRUEFIELD_WORKER_URL/wake`.
- The sandbox output cap is 4,000,000 bytes, below the hosted function's 4.5 MB response limit.

**Evidence.** `flow.test.ts`: "runs the query on the worker process when TRUEFIELD_WORKER_URL is set". The test spawns the real worker and checks ownership, the file-read refusal and the token gate.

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
- In production the query sandbox refuses to run without the OS wrapper (`SANDBOX_WRAPPER`) unless `TRUEFIELD_ALLOW_UNWRAPPED_SANDBOX=1` is set on purpose.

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

## D26. The worker proves its sandbox before it takes work

**Decision.**
- `server/worker/sandbox-wrapper.sh` is the Linux boundary for every job. All its controls apply to the whole process tree:
  - `systemd-run --scope` gives a transient cgroup with MemoryMax (no swap), TasksMax and CPUQuota;
  - `bwrap --unshare-all` gives no network and a read-only filesystem except the job directory, with a private `/tmp`;
  - `prlimit` caps file size and CPU seconds;
  - jobs run as the unprivileged `arthur-sandbox` user.
- When `NODE_ENV=production`, the worker runs `checkSandboxBoundary()` at startup and exits non-zero if any sentinel escapes. The sentinels test network reach, allocating 3× the memory limit, and writing outside the job directory. `pnpm worker --check-sandbox` runs the same check as a deploy gate.
- Production has no override: `TRUEFIELD_ALLOW_UNWRAPPED_SANDBOX` is ignored there.
- Each sandbox runs in its own process group, so the deadline kills the whole tree. An external SIGKILL is reported as a memory stop (`killed`), not as a generic crash.
- A production web process never runs ingest. Without a worker URL, the job stays queued for the polling worker.

**Evidence.** `sandbox.test.ts`: "the startup boundary check fails a wrapper that contains nothing", "a production worker can't opt out of the wrapper", and the memory test, which now accepts only DuckDB's OOM error or an external kill. Running the wrapper itself needs Linux, so it is a deploy check.

## D27. Leases, admission and quota at the moments that matter

**Decision.**
- **Leases.** An ingest renews its lease every 2.5 minutes. If renewal fails, its sandbox is stopped and nothing is published. Publication and failure are both fenced on `lease_owner`, `attempt` and an unexpired lease. A failed attempt removes its own upload.
- **Quota.** The real size of the processed copy is checked against the quota before it is stored.
- **Query admission** happens before staging:
  - a per-worker slot (CPU count) and per-user slot (2);
  - an atomic reservation of the full deadline against today's query time, settled to the time actually used.
- **Query deadline.** Staging counts against it. A query re-checks that its project still exists before returning rows.
- **Purges.** A purge keeps sweeping until the longest ingest (30 minutes) plus a lease has passed. It retries multipart aborts on every run until storage confirms them; only "already gone" counts as done.
- **Resume.**
  - Storage's part list is the only record of progress. Parts count only at their exact expected length.
  - The consent screen recognises an upload already reserved, so a resume near the quota isn't blocked.
  - S3 ListParts is paginated.

**Evidence.** `flow.test.ts`: "admits queries atomically…", "caps concurrent queries per user…", "a query on a project deleted while it runs…", "refuses to store a processed copy that doesn't fit…", "resume near the quota…".

## D28. Server table export

**Decision.** The worker runs the compiled query in its sandbox in `export` mode, writing CSV or Parquet inside the job directory only. It stores the file under `u/<owner>/<project>/exports/` and returns a 15-minute download link: presigned GET on S3, an HMAC token in development. A purge row removes the file after the link expires. A project delete also removes it.

**Evidence.** `flow.test.ts`: "exports a server table as CSV and Parquet through the sandbox…".

## D29. Saved states stay saved; relink never strands the manifest

**Decision.**
- **Story points.** A story point stores a snapshot: the worksheet (encodings, filters, formatting), every dataset's steps and calculated fields, and source versions and hashes. It renders from that snapshot. When the sheet or its preparation changes, the point says so and offers "Use the sheet as it is now". When the data was relinked with different contents, it says that the numbers now use the new data.
- **Exports** draw from a result snapshot that stays pinned for the current data version. Each export record stores `resultHash`, the hash of the exact values drawn.
- **Transparent background.** Chart export offers it (PRD §7.8), and the preview shows a transparent image on a checkerboard.
- **Relink order:**
  1. The new file is imported into a new versioned table (`src_<id>_v<n>_<rand>`).
  2. The column check runs; a mismatch drops that table.
  3. Different contents wait for the student's confirmation, with the import kept so confirming doesn't read the file again.
  4. The manifest switches to the new table and is saved (awaited).
  5. The old table is dropped last.
  A crash at any step leaves the saved manifest naming a table with its own data. Anything else is an orphan, dropped on the next open.

**Evidence.** `lib/model/story.test.ts`, `lib/client/snapshot.test.ts`, `lib/chart/footer-wrap.test.ts` (transparent), and `e2e/relink.spec.ts`: "a crash between importing a relinked file and saving the project keeps the saved data", "relinking a different file with the same columns asks first".

## D30. D9 revised to match what is built: orchestration, isolation, pilot host, rough cost

**Revises D9 and D16.** D9 named Inngest Connect and gVisor. What is built and tested uses neither. This entry records the actual choice and the reasons, so D9 is no longer contradicted.

**Orchestration: Postgres job table plus HTTP wake, not Inngest.** *This departs from the studio default. Nate can reverse it.*
- The job table already provides durability, leases (`FOR UPDATE SKIP LOCKED`), attempt caps, heartbeats and fencing (D18, D27).
- The worker is long-running and polls, so a wake request is only a latency optimisation.
- Inngest would add a second source of job state that has to be reconciled with the lease fences.
- If Nate wants Inngest, it fits as the wake transport only: an event that calls the worker's `/wake`. The job table stays the source of truth.

**Isolation: bubblewrap plus systemd cgroups (D26), not gVisor.** bwrap gives exact read-only mounts, no network and a private `/tmp`. The transient cgroup gives tree-wide memory, PID and CPU limits. The worker proves both at startup with definite-outcome probes and a real smoke query. gVisor (`runsc`) can still be layered underneath for syscall filtering. It isn't required, because the boundary check is what gates the deploy.

**Pilot host (proposed).** One AWS EC2 `m7g.xlarge` (4 vCPU Graviton, 16 GiB) in us-east-1, next to the Supabase project's US region. Ubuntu 24.04 with `bubblewrap` and systemd, 100 GiB gp3 for cache and scratch. That gives 4 query slots (D27).

**Rough cost, from public list prices; to verify on the first bill:**

| Item | Basis | Rough cost |
|---|---|---|
| Worker | m7g.xlarge on demand ≈ $0.163/h, always on | ≈ $120/month |
| Scratch and cache disk | 100 GiB gp3 ≈ $0.08/GiB-month | ≈ $8/month |
| Storage | Supabase Pro includes 100 GB, then ≈ $0.021/GB-month. Truefield stores the original plus the processed copy (≈ 2× the upload) | ≈ $0.04 per uploaded GB-month beyond the included 100 GB |
| Staging transfer | The processed copy moves from Storage to the worker once per cold cache. Supabase egress beyond the included 250 GB ≈ $0.09/GB | ≈ $0.09 per cold GB staged; warm queries cost nothing extra |
| Query time | One worker-hour spread over 4 slots | ≈ $0.04 per query-hour at full use; ≈ $0.16 per query-hour at 25% use (the realistic pilot figure) |

The D6 defaults (5 GB per account, 60 query-minutes a day) work out to roughly $0.20 a month in storage and at most $0.16 a day in query time per active user, against a fixed worker cost of about $128 a month.

## D31. Standard stack: server compute runs in Vercel functions (supersedes D9's worker host, D11, D16, D26, D30)

**Nate's direction (2026-12-04):** use the standard stack, which is Clerk, Supabase and Vercel, and finish the app. There is no separate worker host.

**Where server work runs.**
- **Ingest** runs in the upload-complete route's `after()`, in the same function, with `maxDuration` 800 s on Pro and a 720 s ingest deadline (`TRUEFIELD_INGEST_DEADLINE_MS`).
- **Queries and exports** run in their own routes (120 s).
- **A Vercel cron** (`/api/cron/sweep`, every 5 minutes, `CRON_SECRET`) does the background work:
  - resumes ingests that a crashed or timed-out function left queued or leased (same lease, attempt and fence rules as D18 and D27);
  - sweeps purges;
  - expires stale uploads;
  - retires projects past retention.
- Function memory is Vercel's Performance tier. Each job gets `TRUEFIELD_ENGINE_MEMORY_MB`.

**The engine** (`lib/server/engine.ts`). Each job gets a fresh in-memory native DuckDB:
- **No credentials in the engine.** Inputs are Supabase signed links to single objects (they answer HEAD and ranged GET), or exact paths on filesystem storage in development. A link grants read access to that one object for the job's duration.
- **Lockdown.**
  - `allowed_paths` lists exactly those inputs, and ingest and export may also write their own work directory.
  - External access is off, configuration is locked, and persistent secrets are off.
  - Extensions are vendored at build time for the deploy platform; they are never downloaded at run time.
- **Guard.** Untrusted SQL must pass the shape guard (one SELECT, no table functions) in the same engine.
- **Limits.**
  - Memory, threads and temp spill are capped.
  - The deadline interrupts the running statement.
  - Results are capped by rows and bytes.
- **Tests.** `lib/server/engine.test.ts` covers:
  - refusals: file reads, globbing, `duckdb_secrets()`, attach, install, set;
  - lockdown for trusted SQL;
  - another link on the same host is denied;
  - CPU and memory bombs;
  - type parity with NativeEngine;
  - CSV-to-Parquet ingest;
  - export.

**Storage.**
- Derived copies are Parquet (zstd), read in place by range requests.
- Originals are read in place during ingest, with no local copy.
- Uploads use Supabase Storage's S3 protocol in session-token mode: access key = project ref, secret = anon key, token = service-role key. The server presigns size-bound part URLs, so the browser never holds a credential.

**What this gives up compared with D26.** There is no OS-level sandbox: a DuckDB memory-safety bug could expose another request in the same function instance. This is accepted for the pilot. The engine holds no credentials, reads only signed single-object links and is locked down. If that changes, Vercel Sandbox (Firecracker microVMs) is the in-stack upgrade path.

**Database.**
- Migrations 0009 and 0010 make hosted Supabase safe:
  - the Data API roles (anon, authenticated) have no access to Truefield's tables, sequences or functions;
  - `requesting_user()` reads the claims Truefield's server sets, without Supabase's `auth` schema.
- The RLS and flow suites pass against the hosted project with two accounts.

**Auth.**
- Clerk runs as a keyless development instance; its claim link is in `.clerk/.tmp/keyless.json`.
- Sign-in and sign-up are combined.
- Clerk's middleware runs only on `/api`, `/sign-in` and `/sign-out`.
- The browser client loads only for someone who has signed in on that browser, and keeps the one-minute session token fresh. A visitor who only uses local projects never contacts Clerk, and the offline and privacy e2e test checks this.

**Inngest** is not used. The job table plus `after()` plus the cron covers durability and retries at pilot scale.

## D32. The product is Truefield (2026-12-09)

Nate: "The name Arthur does not work. We cannot use it, so we're going to switch it to Truefield." Branding is otherwise unchanged.

- Production is https://truefield.io (registered with Vercel); `www.truefield.io` redirects to it with a 308.
- Renamed: every user-visible string, the project backup format (`.truefield`, format `truefield-project`), environment variables (`TRUEFIELD_*`), the service worker cache (`truefield-v4`), the account flag, the dev session cookie and the package name.
- Kept, because they name stored data that no user sees: the browser database `arthur`, OPFS files `arthur_<project>`, the Supabase project and bucket `arthur`, the Postgres role `arthur_app`, and the Vercel project `arthur`. Renaming them would orphan existing projects for no visible gain.
- `.arthur` backups made before the rename still import.

## D33. Agent access ships before the blind test (2026-12-09)

Nate wants Truefield usable from Claude, ChatGPT, Gemini and other agents now, so users can test it; this moves PRD §7.10 ahead of the blind test in the §11 build order.

- One remote MCP server at `https://truefield.io/mcp` (Streamable HTTP, `mcp-handler`). Users sign in with their Truefield account through Clerk OAuth; the host app (Claude, ChatGPT) never shares its own account with Truefield.
- Tools: `render_chart` (data in, story-styled chart and story check out), `check_story` (brief plus headlines), `story_method` (the rules). A `make_a_chart` prompt and the server instructions tell the agent to ask for the audience, the action, the main point and the focus before drawing, and to write the headline from the user's own point (§1, §8: the engine never writes the point).
- The chart comes back as a PNG for every host, and as an MCP Apps view (score, findings, PNG and SVG downloads) in hosts that support it. The view is one self-contained page with no network access.
- Rendering runs the same `compileChart` → engine → `buildSpec` path as the website, on the server's locked-down DuckDB (D31), rasterized with Geist. Data sent by an agent is processed in a temporary folder and not kept.
- Team brand kits (an accent color and a footer applied to every member's charts) are the next step: Clerk Organizations plus a `brand_kits` table. The render path already takes a kit. Billing and usage caps come with plans (§7.12).
