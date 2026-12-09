// Server-mode data plane (decision D31). Parsing and SQL run in the analysis engine
// (lib/server/engine.ts) inside the request's own function, reading stored files through
// short-lived single-object links. Ingest runs as the service role (it updates rows on the user's
// behalf after RLS-checked requests queued it); queries run as the user.
import { mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { ImportOptions, type Dataset, type Project, type Source } from "@/lib/model/schema";
import type { QueryResult } from "@/lib/engine/result";
import { extensionFor, importSelect } from "@/lib/engine/ingest";
import { ident } from "@/lib/query/sql";
import { DEFAULT_LIMITS, runEngineJob } from "./engine";
import { asService, asUser } from "./db";
import { limits } from "./config";
import { keys, storage } from "./storage";
import { ApiError } from "./service";

const WORK = () => path.resolve(/*turbopackIgnore: true*/ process.env.TRUEFIELD_WORK_DIR ?? path.join(os.tmpdir(), "truefield-work"));
const LEASE_MS = 10 * 60_000;
const envNum = (k: string, d: number) => (Number(process.env[k]) > 0 ? Number(process.env[k]) : d);
/**
 * Longest an ingest may run: under the function's own time limit on Vercel (TRUEFIELD_INGEST_DEADLINE_MS).
 * A purge waits this long plus a lease before it settles.
 */
export const INGEST_DEADLINE_MS = envNum("TRUEFIELD_INGEST_DEADLINE_MS", 30 * 60_000);
/** Engine memory and scratch per job, sized to the function (Vercel /tmp and memory). */
const ENGINE = () => ({ memoryMb: envNum("TRUEFIELD_ENGINE_MEMORY_MB", 1024), tempMb: envNum("TRUEFIELD_ENGINE_TEMP_MB", 1024), threads: envNum("TRUEFIELD_ENGINE_THREADS", 2) });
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
  // Heartbeat: keep the lease while this attempt works. If it can't be renewed (another worker
  // reclaimed the job, or the project was deleted), stop the sandbox and publish nothing.
  const lost = new AbortController();
  const beat = setInterval(() => {
    asService((tx) => tx`UPDATE public.jobs SET lease_expires_at = now() + ${`${LEASE_MS} milliseconds`}::interval WHERE id = ${job.id} AND status = 'running' AND lease_owner = ${workerId} AND attempt = ${job.attempt} AND lease_expires_at > now() RETURNING id`)
      .then((r) => r.length || lost.abort())
      .catch(() => {});
  }, LEASE_MS / 4);
  try {
    // The job's payload is user-supplied: bind the upload to the job's owner, project and source,
    // and the object to the owner's project prefix, before touching storage (D22).
    const [u] = await asService((tx) => tx<{ object_key: string; file_name: string; dataset_name: string; options: unknown; size: string }[]>`
      SELECT object_key, file_name, dataset_name, options, size FROM public.uploads
      WHERE id = ${job.payload.uploadId} AND owner = ${job.owner} AND project_id = ${job.project_id} AND source_id = ${job.payload.sourceId} AND status = 'completed'`);
    if (!u) throw new Error("The upload record is missing.");
    assertOwnedKey(u.object_key, job.owner, job.project_id);
    const options = ImportOptions.parse(u.options);
    // Read in place: a link to this one object (or its path on filesystem storage), no local copy.
    const original = await storage().readUrl(u.object_key, INGEST_DEADLINE_MS / 1000 + 300);

    const table = `src_${job.payload.sourceId.replace(/^src_/, "")}`;
    const ext = extensionFor(options.format);
    const r = await runEngineJob({
      mode: "ingest",
      workDir: dir,
      inputs: [original],
      load: ext && ext !== "parquet" && ext !== "json" ? [ext] : [],
      sql: importSelect(original, options),
      untrusted: false,
      limits: { ...ENGINE(), deadlineMs: INGEST_DEADLINE_MS },
      signal: lost.signal,
    });
    if (lost.signal.aborted) throw new LeaseLost();
    if (!r.ok) throw new Error(r.kind === "timeout" ? "Reading the file took too long." : r.kind === "too_large" ? r.reason : `Truefield couldn't read this file: ${r.reason}`);

    // The processed copy counts against the quota (D24): check its real size before storing it.
    // Usage without this source's own reservation, plus what it will really hold.
    const derivedFile = path.join(dir, "derived.parquet");
    const derivedSize = statSync(derivedFile).size;
    // Reserve it atomically: the account row is locked, this source's reservation is set to the
    // real size, and the total is checked in the same transaction. Concurrent imports queue on
    // the lock and each sees the others' reservations.
    const fits = await asService(async (tx) => {
      await tx`SELECT 1 FROM public.accounts WHERE owner = ${job.owner} FOR UPDATE`;
      await tx`UPDATE public.sources SET derived_size = ${derivedSize} WHERE id = ${job.payload.sourceId}`;
      const [r] = await tx<{ used: string }[]>`SELECT public.storage_used(${job.owner}) AS used`;
      if (Number(r?.used ?? 0) > limits().quotaBytes) {
        await tx`UPDATE public.sources SET derived_size = 0 WHERE id = ${job.payload.sourceId}`;
        return false;
      }
      await tx`UPDATE public.accounts SET bytes_reserved = ${Number(r!.used)} WHERE owner = ${job.owner}`;
      return true;
    });
    if (!fits) throw new Error(`The processed copy of this file (${Math.round(derivedSize / 1e6)} MB) doesn't fit in your remaining space. Delete a server project and upload it again.`);
    const derived = keys.derived(job.owner, job.project_id, job.payload.sourceId, `${job.id}-a${job.attempt}`);
    await storage().upload(derived, derivedFile);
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
      const [held] = await tx`SELECT 1 FROM public.jobs WHERE id = ${job.id} AND status = 'running' AND lease_owner = ${workerId} AND attempt = ${job.attempt} AND lease_expires_at > now() FOR UPDATE`;
      if (!held) throw new LeaseLost();
      const [live] = await tx`SELECT 1 FROM public.sources WHERE id = ${source.id} FOR UPDATE`;
      if (!live) throw new LeaseLost();
      await tx`UPDATE public.sources SET status = 'ready', derived_key = ${derived}, derived_size = ${derivedSize}, table_name = ${table}, updated_at = now() WHERE id = ${source.id}`;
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
      const r = await tx`UPDATE public.jobs SET status = 'failed', error = ${msg.slice(0, 500)}, lease_owner = NULL, updated_at = now() WHERE id = ${job.id} AND lease_owner = ${workerId} AND attempt = ${job.attempt} RETURNING id`;
      // A failed import keeps nothing: not this attempt's processed copy, and not the original (the
      // source is in error and can't be retried; the student uploads again). Usage then matches storage.
      if (r.length) {
        await tx`UPDATE public.sources SET status = 'error', error = ${msg.slice(0, 500)}, updated_at = now() WHERE id = ${job.payload.sourceId}`;
        const [src] = await tx<{ object_key: string | null }[]>`SELECT object_key FROM public.sources WHERE id = ${job.payload.sourceId}`;
        const key = src?.object_key;
        const folder = key ? key.slice(0, key.lastIndexOf("/", key.lastIndexOf("/") - 1) + 1) : null;
        if (folder) await tx`INSERT INTO public.purges (owner, project_id, prefix, source_ids) VALUES (${job.owner}, ${job.project_id}, ${folder}, ${[job.payload.sourceId]})`;
        await tx`UPDATE public.accounts SET bytes_reserved = public.storage_used(${job.owner}) WHERE owner = ${job.owner}`;
      }
      if (uploaded) await storage().removePrefix(uploaded.slice(0, uploaded.lastIndexOf("/") + 1)).catch(() => {});
    });
  } finally {
    clearInterval(beat);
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
  // An ingest that started just before the delete can upload up to INGEST_DEADLINE_MS later (its
  // heartbeat stops it sooner); keep sweeping the prefix until that window has passed.
  const settle = opts.settleMs ?? INGEST_DEADLINE_MS + LEASE_MS + 60_000;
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
      // Open multipart sessions hold parts that a prefix delete doesn't reach. Abort each on every
      // run until storage confirms it (an already-gone upload counts as confirmed).
      const pending: { key: string; id: string }[] = [];
      for (const m of p.multiparts) await storage().abortMultipart(m.key, m.id).catch(() => pending.push(m));
      if (pending.length !== p.multiparts.length) await asService((tx) => tx`UPDATE public.purges SET multiparts = ${tx.json(pending as never)} WHERE id = ${p.id}`);
      // Then ask storage itself: an upload whose id never reached Truefield's records is found by prefix.
      await storage().abortUploadsUnder(p.prefix);
      await storage().removePrefix(p.prefix);
      if (pending.length) throw new Error(`${pending.length} multipart upload(s) not yet aborted`);
      if (p.settled) await asService((tx) => tx`UPDATE public.purges SET done_at = now(), error = NULL WHERE id = ${p.id}`);
    } catch (e) {
      await asService((tx) => tx`UPDATE public.purges SET error = ${String(e instanceof Error ? e.message : e).slice(0, 500)} WHERE id = ${p.id}`);
    }
  }
  return due.length;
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
  // Expiry hands the upload's folder to a durable purge in the same transaction that removes the
  // records: the purge aborts its multipart (and any storage finds under the folder) until confirmed.
  const expired = await asService(async (tx) => {
    const rows = await tx<{ object_key: string; multipart_id: string | null; source_id: string; owner: string; project_id: string }[]>`
      UPDATE public.uploads SET status = 'expired' WHERE status = 'open' AND expires_at < now() RETURNING object_key, multipart_id, source_id, owner, project_id`;
    for (const u of rows) {
      const folder = u.object_key.slice(0, u.object_key.lastIndexOf("/", u.object_key.lastIndexOf("/") - 1) + 1);
      await tx`INSERT INTO public.purges (owner, project_id, prefix, source_ids, multiparts) VALUES (${u.owner}, ${u.project_id}, ${folder}, ${[u.source_id]}, ${tx.json((u.multipart_id ? [{ key: u.object_key, id: u.multipart_id }] : []) as never)})`;
      await tx`DELETE FROM public.sources WHERE id = ${u.source_id} AND status = 'uploading'`;
    }
    for (const owner of new Set(rows.map((u) => u.owner))) await tx`UPDATE public.accounts SET bytes_reserved = public.storage_used(${owner}) WHERE owner = ${owner}`;
    return rows;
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

/** Test barriers: run at fixed points so races can be reproduced exactly. Never set in production. */
export const testHooks: { afterSandbox?: () => Promise<void> } = {};

/** Queries running in this function instance, overall and per user (admission control). */
const running = { total: 0, byUser: new Map<string, number>() };
export const QUERY_SLOTS = { total: Math.max(2, os.cpus().length), perUser: 2 };

/** A view per ready source over its stored Parquet file, and the exact inputs the engine may read. */
async function sourceViews(uid: string, projectId: string, sources: { id: string; derived_key: string; table_name: string }[], seconds: number) {
  const inputs: string[] = [];
  const prelude: string[] = [];
  for (const s of sources) {
    assertOwnedKey(s.derived_key, uid, projectId);
    const at = await storage().readUrl(s.derived_key, seconds);
    inputs.push(at);
    prelude.push(`CREATE VIEW ${ident(s.table_name)} AS SELECT * FROM read_parquet('${at.replaceAll("'", "''")}')`);
  }
  return { inputs, prelude };
}

/** Writes a query's full result as CSV or Parquet in the sandbox and returns a short-lived download link (PRD §7.8). */
export async function exportProjectQuery(uid: string, projectId: string, sql: string, format: "csv" | "parquet", origin: string, fileName: string): Promise<{ url: string; rowCount: number }> {
  const target = { format, origin, fileName, url: "" };
  const r = await runProjectQuery(uid, projectId, sql, target);
  return { url: target.url, rowCount: r.rowCount ?? 0 };
}

export async function runProjectQuery(uid: string, projectId: string, sql: string, exportAs?: { format: "csv" | "parquet"; origin: string; fileName: string; url: string }): Promise<QueryResult & { truncated: boolean; ms: number; rowCount?: number }> {
  if (typeof sql !== "string" || !sql.trim() || sql.length > 200_000) throw new ApiError(400, "Missing or oversized query.");
  const L = limits();
  const deadline = DEFAULT_LIMITS.deadlineMs;
  // Admission before any work: a slot on this worker, then the whole deadline reserved against
  // today's query time in one UPDATE, so concurrent requests can't all pass the same check.
  const mine = running.byUser.get(uid) ?? 0;
  if (running.total >= QUERY_SLOTS.total || mine >= QUERY_SLOTS.perUser) throw new ApiError(429, "The server is busy with your other queries. Try again in a moment.");
  running.total++;
  running.byUser.set(uid, mine + 1);
  let reserved = 0;
  const dir = mkdtempSync(path.join(ensure(WORK()), "q-"));
  const t0 = Date.now();
  try {
    const sources = await asUser(uid, async (tx) => {
      const [p] = await tx`SELECT 1 FROM public.projects WHERE id = ${projectId} AND deleted_at IS NULL`;
      if (!p) throw new ApiError(404, "Project not found.");
      await tx`INSERT INTO public.accounts (owner) VALUES (${uid}) ON CONFLICT (owner) DO NOTHING`;
      const [ok] = await tx`
        UPDATE public.accounts SET
          query_ms_today = CASE WHEN usage_day = current_date THEN query_ms_today ELSE 0 END + ${deadline},
          usage_day = current_date
        WHERE owner = ${uid} AND CASE WHEN usage_day = current_date THEN query_ms_today ELSE 0 END + ${deadline} <= ${L.queryMsPerDay}
        RETURNING 1`;
      if (!ok) throw new ApiError(429, "You've used today's server query time. It resets at midnight UTC; local projects aren't limited.");
      reserved = deadline;
      return tx<{ id: string; derived_key: string; table_name: string }[]>`
        SELECT id, derived_key, table_name FROM public.sources WHERE project_id = ${projectId} AND status = 'ready' AND derived_key IS NOT NULL ORDER BY id`;
    });

    const { inputs, prelude } = await sourceViews(uid, projectId, sources, deadline / 1000 + 120);
    const left = deadline - (Date.now() - t0);
    if (left <= 1000) throw new ApiError(504, `The query took longer than ${Math.round(deadline / 1000)} seconds and was stopped.`);
    // Every statement from the browser is untrusted, compiled or not (D1).
    const r = await runEngineJob({
      mode: exportAs ? "export" : "query",
      exportFormat: exportAs?.format,
      workDir: dir,
      inputs,
      prelude,
      sql,
      untrusted: true,
      limits: { ...ENGINE(), deadlineMs: left },
    });
    await testHooks.afterSandbox?.();
    // The project may have been deleted while this ran: return nothing from a deleted project.
    const [still] = await asUser(uid, (tx) => tx`SELECT 1 FROM public.projects WHERE id = ${projectId} AND deleted_at IS NULL`);
    if (!still) throw new ApiError(404, "Project not found.");
    if (!r.ok) throw new ApiError(r.kind === "refused" ? 400 : r.kind === "timeout" ? 504 : r.kind === "too_large" ? 413 : 500, r.reason);
    if (exportAs) {
      // The file goes under the project's own prefix (a project delete purges it) and is
      // removed after its link expires; the browser downloads it straight from storage.
      const key = `${keys.project(uid, projectId)}exports/${randomBytes(8).toString("hex")}.${exportAs.format}`;
      const file = path.join(dir, `export.${exportAs.format}`);
      // The export counts against the quota while it exists (about 15 minutes).
      const [acct] = await asService((tx) => tx<{ used: string }[]>`SELECT public.storage_used(${uid}) AS used`);
      if (Number(acct?.used ?? 0) + statSync(file).size > L.quotaBytes) throw new ApiError(413, "This export is larger than your remaining space. Filter the table or delete a server project first.");
      // Intent first: the cleanup is recorded before the file exists, so nothing can strand it.
      await asService((tx) => tx`INSERT INTO public.purges (owner, project_id, prefix, last_run_at) VALUES (${uid}, ${projectId}, ${key}, now() + interval '15 minutes')`);
      await storage().upload(key, file);
      // Fence: sign the link only if the project still exists now that the file is stored.
      const [live] = await asUser(uid, (tx) => tx`SELECT 1 FROM public.projects WHERE id = ${projectId} AND deleted_at IS NULL`);
      if (!live) {
        await storage().removePrefix(key).catch(() => {});
        throw new ApiError(404, "Project not found.");
      }
      exportAs.url = await storage().grantDownload(key, exportAs.origin, exportAs.fileName);
    }
    return { columns: r.columns, rows: r.rows, truncated: r.truncated, ms: Date.now() - t0, rowCount: r.rowCount };
  } finally {
    // Settle the reservation to the time actually used.
    if (reserved) {
      const used = Date.now() - t0;
      await asUser(uid, (tx) => tx`UPDATE public.accounts SET query_ms_today = greatest(0, query_ms_today - ${reserved} + ${used}) WHERE owner = ${uid} AND usage_day = current_date`).catch(() => {});
    }
    running.total--;
    const n = (running.byUser.get(uid) ?? 1) - 1;
    if (n) running.byUser.set(uid, n);
    else running.byUser.delete(uid);
    rmSync(dir, { recursive: true, force: true });
  }
}
