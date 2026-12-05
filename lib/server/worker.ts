// Server-mode data plane (decision D9): a trusted coordinator stages files from storage into a
// per-job directory and runs parsing and SQL in a credential-free sandbox (server/worker/sandbox).
// Ingest runs as the service role (it updates rows on the user's behalf after RLS-checked requests
// queued it); queries run as the user.
import { mkdirSync, mkdtempSync, existsSync, linkSync, copyFileSync, renameSync, rmSync, readdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { ImportOptions, type Dataset, type Project, type Source } from "@/lib/model/schema";
import type { QueryResult } from "@/lib/engine/result";
import { extensionFor, importSql } from "@/lib/engine/ingest";
import { ident } from "@/lib/query/sql";
import { runSandboxed } from "@/server/worker/sandbox";
import { asService, asUser } from "./db";
import { limits } from "./config";
import { keys, storage } from "./storage";
import { ApiError } from "./service";

const WORK = () => path.resolve(/*turbopackIgnore: true*/ process.env.ARTHUR_WORK_DIR ?? path.join(os.tmpdir(), "arthur-work"));
const CACHE = () => path.resolve(/*turbopackIgnore: true*/ process.env.ARTHUR_CACHE_DIR ?? ".data/cache");
const EXT_DIR = () => path.resolve(/*turbopackIgnore: true*/ process.env.ARTHUR_DUCKDB_EXT ?? ".data/duckdb-ext");
const LEASE_MS = 10 * 60_000;
const workerId = `w_${process.pid}_${randomBytes(3).toString("hex")}`;

// ---------------------------------------------------------------- ingest

/** This attempt no longer holds the job's lease (or its source was deleted); it must not publish. */
class LeaseLost extends Error {}

interface IngestPayload {
  uploadId: string;
  sourceId: string;
}

/** Claim one queued ingest job (or a specific one). Returns null if none is available. */
async function claim(jobId?: string) {
  const [j] = await asService((tx) => tx<{ id: string; owner: string; project_id: string; payload: IngestPayload; attempt: number }[]>`
    UPDATE public.jobs SET status = 'running', attempt = attempt + 1, lease_owner = ${workerId},
      lease_expires_at = now() + ${`${LEASE_MS} milliseconds`}::interval, updated_at = now()
    WHERE id = (
      SELECT id FROM public.jobs
      WHERE kind = 'ingest' AND ${jobId ? tx`id = ${jobId}` : tx`true`}
        AND (status = 'queued' OR (status = 'running' AND lease_expires_at < now() AND attempt < 3))
      ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING id, owner, project_id, payload, attempt`);
  return j ?? null;
}

export async function runIngest(jobId?: string): Promise<boolean> {
  const job = await claim(jobId);
  if (!job) return false;
  const dir = mkdtempSync(path.join(ensure(WORK()), "ingest-"));
  let uploaded: string | null = null;
  try {
    // The job's payload is user-supplied: bind the upload to the job's owner, project and source,
    // and the object to the owner's project prefix, before touching storage (D22).
    const [u] = await asService((tx) => tx<{ object_key: string; file_name: string; dataset_name: string; options: unknown; size: string }[]>`
      SELECT object_key, file_name, dataset_name, options, size FROM public.uploads
      WHERE id = ${job.payload.uploadId} AND owner = ${job.owner} AND project_id = ${job.project_id} AND source_id = ${job.payload.sourceId} AND status = 'completed'`);
    if (!u) throw new Error("The upload record is missing.");
    assertOwnedKey(u.object_key, job.owner, job.project_id);
    const options = ImportOptions.parse(u.options);
    const original = path.join(dir, `original.${options.format}`);
    await storage().download(u.object_key, original);

    const table = `src_${job.payload.sourceId.replace(/^src_/, "")}`;
    const ext = extensionFor(options.format);
    const r = await runSandboxed({
      jobDir: dir,
      mode: "ingest",
      database: path.join(dir, "source.duckdb"),
      extensionDir: EXT_DIR(),
      load: ext ? [ext] : [],
      attach: {},
      prelude: [],
      sql: importSql(table, original, options),
      untrusted: false,
      limits: { deadlineMs: 30 * 60_000, memoryMb: 2048, threads: 2 },
    });
    if (!r.ok) throw new Error(r.kind === "timeout" ? "Reading the file took too long." : `Arthur couldn't read this file: ${r.reason}`);

    const derived = keys.derived(job.owner, job.project_id, job.payload.sourceId, `${job.id}-a${job.attempt}`);
    await storage().upload(derived, path.join(dir, "source.duckdb"));
    uploaded = derived;

    const source: Source = {
      id: job.payload.sourceId,
      name: u.dataset_name,
      fileName: u.file_name,
      size: Number(u.size),
      options,
      table,
      columns: r.columns,
      rowCount: r.rowCount ?? 0,
      stored: true,
      status: "ready",
      addedAt: Date.now(),
      version: 1,
    };
    const dataset: Dataset = { id: `ds_${source.id.replace(/^src_/, "")}`, name: source.name, base: { kind: "source", sourceId: source.id }, steps: [], cursor: 0, calcFields: [] };
    await asService(async (tx) => {
      // Fence: publish only while this worker still holds the lease and the source still exists.
      // A late attempt after a reclaim, or after the project was deleted, publishes nothing.
      const [held] = await tx`SELECT 1 FROM public.jobs WHERE id = ${job.id} AND status = 'running' AND lease_owner = ${workerId} AND lease_expires_at > now() FOR UPDATE`;
      if (!held) throw new LeaseLost();
      const [live] = await tx`SELECT 1 FROM public.sources WHERE id = ${source.id} FOR UPDATE`;
      if (!live) throw new LeaseLost();
      await tx`UPDATE public.sources SET status = 'ready', derived_key = ${derived}, derived_size = ${statSync(path.join(dir, "source.duckdb")).size}, table_name = ${table}, updated_at = now() WHERE id = ${source.id}`;
      // Replace the 2 × size estimate with what is actually stored.
      await tx`UPDATE public.accounts SET bytes_reserved = public.storage_used(${job.owner}) WHERE owner = ${job.owner}`;
      const [p] = await tx<{ manifest: Project }[]>`SELECT manifest FROM public.projects WHERE id = ${job.project_id} FOR UPDATE`;
      if (p) {
        const m = p.manifest;
        m.sources = [...m.sources.filter((s) => s.id !== source.id), source];
        if (!m.datasets.some((d) => d.base.kind === "source" && d.base.sourceId === source.id)) m.datasets.push(dataset);
        m.audit = [...(m.audit ?? []), { at: Date.now(), datasetId: dataset.id, action: "import", op: "import", summary: `Imported ${u.file_name} (${source.rowCount.toLocaleString()} rows, ${source.columns.length} columns)`, rowsBefore: null, rowsAfter: source.rowCount, reversible: false }];
        m.updatedAt = Date.now();
        await tx`UPDATE public.projects SET manifest = ${tx.json(m as never)}, version = version + 1, updated_at = now() WHERE id = ${job.project_id}`;
      }
      await tx`UPDATE public.jobs SET status = 'done', result = ${tx.json({ columns: source.columns, rowCount: source.rowCount } as never)}, lease_owner = NULL, updated_at = now() WHERE id = ${job.id}`;
    });
  } catch (e) {
    if (e instanceof LeaseLost) {
      // Another attempt owns the job now (or the project is gone): leave its state alone, and
      // remove the file this attempt uploaded. Its key is attempt-specific, so no one else uses it.
      if (uploaded) await storage().removePrefix(uploaded.slice(0, uploaded.lastIndexOf("/") + 1)).catch(() => {});
      return true;
    }
    const msg = e instanceof Error ? e.message : String(e);
    await asService(async (tx) => {
      // Only the lease holder records the failure.
      const r = await tx`UPDATE public.jobs SET status = 'failed', error = ${msg.slice(0, 500)}, lease_owner = NULL, updated_at = now() WHERE id = ${job.id} AND lease_owner = ${workerId} RETURNING id`;
      if (r.length) await tx`UPDATE public.sources SET status = 'error', error = ${msg.slice(0, 500)}, updated_at = now() WHERE id = ${job.payload.sourceId}`;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return true;
}

/** Drain the queue (worker process loop, or a dev in-process kick). */
export async function drainIngest(): Promise<number> {
  let n = 0;
  while (await runIngest()) n++;
  return n;
}

// ---------------------------------------------------------------- purges

/**
 * Sweep queued purges (decision D18). A purge is swept at most every `everyMs` and is done once
 * it's older than `settleMs`: by then any ingest that was running at delete time has lost its
 * lease, so nothing can write under the prefix again.
 */
export async function runPurges(opts: { settleMs?: number; everyMs?: number } = {}): Promise<number> {
  const settle = opts.settleMs ?? LEASE_MS + 60_000;
  const every = opts.everyMs ?? 5 * 60_000;
  const due = await asService((tx) => tx<{ id: string; prefix: string; settled: boolean; source_ids: string[]; multiparts: { key: string; id: string }[]; runs: number }[]>`
    UPDATE public.purges SET last_run_at = now(), runs = runs + 1
    WHERE id IN (
      SELECT id FROM public.purges
      WHERE done_at IS NULL AND (last_run_at IS NULL OR last_run_at <= now() - ${`${every} milliseconds`}::interval)
      ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED)
    RETURNING id, prefix, source_ids, multiparts, runs, created_at <= now() - ${`${settle} milliseconds`}::interval AS settled`);
  for (const p of due) {
    try {
      // Open multipart sessions hold parts that a prefix delete doesn't reach.
      if (p.runs === 1) for (const m of p.multiparts) await storage().abortMultipart(m.key, m.id).catch(() => {});
      evictCache(p.source_ids);
      await storage().removePrefix(p.prefix);
      if (p.settled) await asService((tx) => tx`UPDATE public.purges SET done_at = now(), error = NULL WHERE id = ${p.id}`);
    } catch (e) {
      await asService((tx) => tx`UPDATE public.purges SET error = ${String(e instanceof Error ? e.message : e).slice(0, 500)} WHERE id = ${p.id}`);
    }
  }
  return due.length;
}

/** Remove this worker's cached copies of the given sources. */
function evictCache(sourceIds: string[]) {
  if (!sourceIds.length || !existsSync(CACHE())) return;
  for (const f of readdirSync(CACHE())) if (sourceIds.some((id) => f.startsWith(`${id}-`))) rmSync(path.join(CACHE(), f), { force: true });
}

/**
 * Every worker's cache: drop copies whose source no longer exists (deleted on another worker's
 * watch) or that nobody has read for `maxIdleMs`.
 */
export async function evictStaleCache(maxIdleMs = 7 * 86_400_000): Promise<number> {
  if (!existsSync(CACHE())) return 0;
  const files = readdirSync(CACHE()).filter((f) => f.endsWith(".duckdb"));
  if (!files.length) return 0;
  const ids = [...new Set(files.map((f) => f.slice(0, f.indexOf("-"))))];
  const live = new Set((await asService((tx) => tx<{ id: string }[]>`SELECT id FROM public.sources WHERE id = ANY(${ids}) AND status = 'ready'`)).map((r) => r.id));
  let n = 0;
  for (const f of files) {
    const file = path.join(CACHE(), f);
    if (!live.has(f.slice(0, f.indexOf("-"))) || Date.now() - statSync(file).atimeMs > maxIdleMs) {
      rmSync(file, { force: true });
      n++;
    }
  }
  return n;
}

// ---------------------------------------------------------------- lifecycle

/**
 * Housekeeping the consent screen and the job model promise (D23):
 * - jobs whose last allowed attempt crashed are marked failed, so nothing stays "running";
 * - open uploads past their expiry are aborted and their quota released;
 * - server projects not opened for their retention period are deleted (the delete trigger
 *   queues the purge of their files).
 */
export async function runLifecycle(): Promise<{ reaped: number; expired: number; retired: number }> {
  const reaped = await asService(async (tx) => {
    const rows = await tx<{ id: string; payload: IngestPayload }[]>`
      UPDATE public.jobs SET status = 'failed', error = 'Processing stopped responding three times. Try the upload again.', lease_owner = NULL, updated_at = now()
      WHERE status = 'running' AND lease_expires_at < now() AND attempt >= 3 RETURNING id, payload`;
    for (const r of rows) if (r.payload?.sourceId) await tx`UPDATE public.sources SET status = 'error', error = 'Processing stopped responding.', updated_at = now() WHERE id = ${r.payload.sourceId} AND status <> 'ready'`;
    return rows.length;
  });
  const expired = await asService((tx) => tx<{ object_key: string; multipart_id: string | null; source_id: string; owner: string }[]>`
    UPDATE public.uploads SET status = 'expired' WHERE status = 'open' AND expires_at < now() RETURNING object_key, multipart_id, source_id, owner`);
  for (const u of expired) if (u.multipart_id) await storage().abortMultipart(u.object_key, u.multipart_id).catch(() => {});
  if (expired.length)
    await asService(async (tx) => {
      await tx`DELETE FROM public.sources WHERE id = ANY(${expired.map((u) => u.source_id)}) AND status = 'uploading'`;
      for (const owner of new Set(expired.map((u) => u.owner)))
        await tx`UPDATE public.accounts SET bytes_reserved = public.storage_used(${owner}) WHERE owner = ${owner}`;
    });
  const retired = await asService((tx) => tx`DELETE FROM public.projects WHERE last_opened_at < now() - make_interval(days => retention_days) RETURNING id`);
  return { reaped, expired: expired.length, retired: retired.length };
}

// ---------------------------------------------------------------- queries

const ensure = (d: string) => (mkdirSync(d, { recursive: true }), d);

/** A storage key the worker reads must sit under the owner's project prefix, whatever a row says. */
export function assertOwnedKey(key: string, owner: string, projectId: string) {
  const prefix = keys.project(owner, projectId);
  if (!key.startsWith(prefix) || key.includes("..") || key.includes("//")) throw new ApiError(403, "A stored file reference doesn't belong to this project.");
}

/** Local copy of a derived source file, fetched once per revision. */
async function cachedDerived(sourceId: string, derivedKey: string): Promise<string> {
  const file = path.join(ensure(CACHE()), `${sourceId}-${derivedKey.split("/").at(-2)}.duckdb`);
  if (existsSync(file)) return file;
  const tmp = `${file}.${randomBytes(4).toString("hex")}.part`;
  await storage().download(derivedKey, tmp);
  renameSync(tmp, file);
  return file;
}

export async function runProjectQuery(uid: string, projectId: string, sql: string): Promise<QueryResult & { truncated: boolean; ms: number }> {
  if (typeof sql !== "string" || !sql.trim() || sql.length > 200_000) throw new ApiError(400, "Missing or oversized query.");
  const L = limits();
  const sources = await asUser(uid, async (tx) => {
    const [p] = await tx`SELECT 1 FROM public.projects WHERE id = ${projectId} AND deleted_at IS NULL`;
    if (!p) throw new ApiError(404, "Project not found.");
    const [a] = await tx<{ ms: string }[]>`SELECT CASE WHEN usage_day = current_date THEN query_ms_today ELSE 0 END AS ms FROM public.accounts`;
    if (Number(a?.ms ?? 0) >= L.queryMsPerDay) throw new ApiError(429, "You've used today's server query time. It resets at midnight UTC; local projects aren't limited.");
    return tx<{ id: string; derived_key: string; table_name: string }[]>`
      SELECT id, derived_key, table_name FROM public.sources WHERE project_id = ${projectId} AND status = 'ready' AND derived_key IS NOT NULL ORDER BY id`;
  });

  const dir = mkdtempSync(path.join(ensure(WORK()), "q-"));
  const t0 = Date.now();
  try {
    const attach: Record<string, string> = {};
    const prelude: string[] = [];
    for (const [i, s] of sources.entries()) {
      assertOwnedKey(s.derived_key, uid, projectId);
      const local = await cachedDerived(s.id, s.derived_key);
      const inJob = path.join(dir, `s${i}.duckdb`);
      try {
        linkSync(local, inJob);
      } catch {
        copyFileSync(local, inJob);
      }
      attach[`s${i}`] = inJob;
      prelude.push(`CREATE VIEW ${ident(s.table_name)} AS SELECT * FROM s${i}.${ident(s.table_name)}`);
    }
    // Every statement from the browser is untrusted, compiled or not (decision D9).
    const r = await runSandboxed({ jobDir: dir, attach, prelude, sql, untrusted: true });
    const ms = Date.now() - t0;
    await asUser(uid, (tx) => tx`
      INSERT INTO public.accounts (owner, query_ms_today, usage_day) VALUES (${uid}, ${ms}, current_date)
      ON CONFLICT (owner) DO UPDATE SET query_ms_today = CASE WHEN accounts.usage_day = current_date THEN accounts.query_ms_today + ${ms} ELSE ${ms} END, usage_day = current_date`);
    if (!r.ok) throw new ApiError(r.kind === "refused" ? 400 : r.kind === "timeout" ? 504 : r.kind === "too_large" ? 413 : 500, r.reason);
    return { columns: r.columns, rows: r.rows, truncated: r.truncated, ms };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
