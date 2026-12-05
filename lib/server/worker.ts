// Server-mode data plane (decision D9): a trusted coordinator stages files from storage into a
// per-job directory and runs parsing and SQL in a credential-free sandbox (server/worker/sandbox).
// Ingest runs as the service role (it updates rows on the user's behalf after RLS-checked requests
// queued it); queries run as the user.
import { mkdirSync, mkdtempSync, existsSync, linkSync, copyFileSync, renameSync, rmSync } from "node:fs";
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
    const [u] = await asService((tx) => tx<{ object_key: string; file_name: string; dataset_name: string; options: unknown; size: string }[]>`
      SELECT object_key, file_name, dataset_name, options, size FROM public.uploads WHERE id = ${job.payload.uploadId}`);
    if (!u) throw new Error("The upload record is missing.");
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
      const [held] = await tx`SELECT 1 FROM public.jobs WHERE id = ${job.id} AND status = 'running' AND lease_owner = ${workerId} FOR UPDATE`;
      if (!held) throw new LeaseLost();
      const [live] = await tx`SELECT 1 FROM public.sources WHERE id = ${source.id} FOR UPDATE`;
      if (!live) throw new LeaseLost();
      await tx`UPDATE public.sources SET status = 'ready', derived_key = ${derived}, table_name = ${table}, updated_at = now() WHERE id = ${source.id}`;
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
  const due = await asService((tx) => tx<{ id: string; prefix: string; settled: boolean }[]>`
    UPDATE public.purges SET last_run_at = now(), runs = runs + 1
    WHERE id IN (
      SELECT id FROM public.purges
      WHERE done_at IS NULL AND (last_run_at IS NULL OR last_run_at <= now() - ${`${every} milliseconds`}::interval)
      ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED)
    RETURNING id, prefix, created_at <= now() - ${`${settle} milliseconds`}::interval AS settled`);
  for (const p of due) {
    try {
      await storage().removePrefix(p.prefix);
      if (p.settled) await asService((tx) => tx`UPDATE public.purges SET done_at = now(), error = NULL WHERE id = ${p.id}`);
    } catch (e) {
      await asService((tx) => tx`UPDATE public.purges SET error = ${String(e instanceof Error ? e.message : e).slice(0, 500)} WHERE id = ${p.id}`);
    }
  }
  return due.length;
}

// ---------------------------------------------------------------- queries

const ensure = (d: string) => (mkdirSync(d, { recursive: true }), d);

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
