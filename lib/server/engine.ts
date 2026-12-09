// Server-side analysis engine (decision D31). Each job gets a fresh in-memory native DuckDB inside
// the request's function. Isolation comes from the engine itself, not the OS:
//   - no credentials: inputs are exact paths, or short-lived signed links to single objects the
//     owner holds (Supabase Storage); DuckDB never sees a storage key or token;
//   - lockdown: allowed_paths lists exactly those inputs (plus the job's own work directory for
//     ingest and export), external access is off, the configuration is locked, extensions can't
//     be installed or loaded once the job starts;
//   - untrusted SQL passes the shape guard (one SELECT, no table functions) in this same engine;
//   - limits: memory, threads, temp spill and a deadline that interrupts the running statement.
import { mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { DuckDBInstance, DuckDBTimestampTZValue, type DuckDBConnection } from "@duckdb/node-api";
import type { QueryResult } from "@/lib/engine/result";
import { nativeCell } from "@/lib/engine/result";
import { checkSerialized, precheck, serializeProbe } from "@/lib/query/guard";
import { toColumnType } from "@/lib/query/types";

// Print TIMESTAMPTZ in UTC, as the browser does, whatever the host zone (parity, D20).
DuckDBTimestampTZValue.timezoneOffsetInMinutes = 0;

export interface EngineLimits {
  memoryMb: number;
  threads: number;
  maxRows: number;
  tempMb: number;
  deadlineMs: number;
  /** Largest JSON result a query may return to the browser. */
  maxOutputBytes: number;
}

export const DEFAULT_LIMITS: EngineLimits = { memoryMb: 1024, threads: 2, maxRows: 10_000, tempMb: 1024, deadlineMs: 60_000, maxOutputBytes: 20 * 1024 * 1024 };

export interface EngineJob {
  /** query: rows back. ingest: `sql` is a SELECT over the file, written to derived.parquet. export: result to export.<fmt>. */
  mode: "query" | "ingest" | "export";
  exportFormat?: "csv" | "parquet";
  /** Writable directory for spill and outputs; nothing else on disk is writable. */
  workDir: string;
  /** The only files or links the job may read. */
  inputs: string[];
  /** Extensions to load before lockdown. */
  load?: string[];
  /** Trusted SQL compiled by Truefield (views over the inputs). Runs before lockdown. */
  prelude?: string[];
  sql: string;
  untrusted: boolean;
  limits?: Partial<EngineLimits>;
  signal?: AbortSignal;
}

export type EngineResult =
  | ({ ok: true; truncated: boolean; rowCount?: number } & QueryResult)
  | { ok: false; kind: "refused" | "error" | "timeout" | "too_large"; reason: string };

/** Where the vendored native extensions live (installed at build time; jobs never download). */
export const extensionDir = () => path.resolve(/*turbopackIgnore: true*/ process.env.TRUEFIELD_DUCKDB_EXT ?? path.join(process.cwd(), "vendor/duckdb-ext"));

const lit = (s: string) => `'${s.replaceAll("'", "''")}'`;
const strip = (sql: string) => sql.trim().replace(/;+\s*$/, "");

export async function runEngineJob(job: EngineJob): Promise<EngineResult> {
  const L = { ...DEFAULT_LIMITS, ...job.limits };
  const work = path.resolve(job.workDir);
  mkdirSync(path.join(work, "tmp"), { recursive: true });
  let db: DuckDBInstance | null = null;
  let conn: DuckDBConnection | null = null;
  let timedOut = false;
  let stopped = false;
  const timer = setTimeout(() => {
    timedOut = true;
    conn?.interrupt();
  }, L.deadlineMs);
  const onAbort = () => {
    stopped = true;
    conn?.interrupt();
  };
  job.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    db = await DuckDBInstance.create(":memory:", {
      memory_limit: `${L.memoryMb}MB`,
      threads: String(L.threads),
      max_temp_directory_size: `${L.tempMb}MB`,
      temp_directory: path.join(work, "tmp"),
      extension_directory: extensionDir(),
      autoinstall_known_extensions: "false",
      autoload_known_extensions: "false",
      allow_community_extensions: "false",
      // No secret store on disk: jobs carry no credentials, and the lockdown forbids the home directory.
      allow_persistent_secrets: "false",
    });
    conn = await db.connect();
    await conn.run("SET TimeZone = 'UTC'");
    const remote = job.inputs.some((i) => /^https?:\/\//.test(i));
    for (const e of [...new Set([...(job.load ?? []), ...(remote ? ["httpfs"] : [])])]) {
      if (!/^[a-z_]{1,20}$/.test(e)) throw new Error("bad extension");
      await conn.run(`LOAD ${e}`);
    }
    for (const s of job.prelude ?? []) await conn.run(s);
    const writable = job.mode === "query" ? [] : [`${work}/`];
    if (job.inputs.length) await conn.run(`SET allowed_paths = [${job.inputs.map(lit).join(", ")}]`);
    if (writable.length) await conn.run(`SET allowed_directories = [${writable.map(lit).join(", ")}]`);
    await conn.run("SET enable_external_access = false");
    await conn.run("SET lock_configuration = true");

    if (job.mode === "ingest") {
      // Trusted import SQL compiled by Truefield; the file it parses is the untrusted part.
      const out = path.join(work, "derived.parquet");
      await conn.run(`COPY (${strip(job.sql)}) TO ${lit(out)} (FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 122880)`);
      const desc = await conn.runAndReadAll(`SELECT * EXCLUDE (__rid) FROM read_parquet(${lit(out)}) LIMIT 0`);
      const n = await conn.runAndReadAll(`SELECT count(*) FROM read_parquet(${lit(out)})`);
      const types = desc.columnTypes().map((t) => t.toString());
      return {
        ok: true,
        columns: desc.columnNames().map((name, i) => ({ name, type: toColumnType(types[i]!), rawType: types[i] })),
        rows: [],
        rowCount: Number(n.getRows()[0]![0]),
        truncated: false,
      };
    }

    if (job.untrusted) {
      const pre = precheck(job.sql);
      if (!pre.ok) return { ok: false, kind: "refused", reason: pre.reason };
      const probe = await conn.runAndReadAll(serializeProbe(job.sql));
      const g = checkSerialized(String(probe.getRows()[0]![0]));
      if (!g.ok) return { ok: false, kind: "refused", reason: g.reason };
    }

    if (job.mode === "export") {
      const fmt = job.exportFormat === "parquet" ? "parquet" : "csv";
      const out = path.join(work, `export.${fmt}`);
      await conn.run(`COPY (SELECT * FROM (${strip(job.sql)})) TO ${lit(out)} (FORMAT ${fmt}${fmt === "csv" ? ", HEADER" : ""})`);
      if (statSync(out).size > L.tempMb * 1024 * 1024) return { ok: false, kind: "too_large", reason: "The export is larger than a server job may write. Filter the table first." };
      const n = await conn.runAndReadAll(`SELECT count(*) FROM (${strip(job.sql)})`);
      return { ok: true, columns: [], rows: [], rowCount: Number(n.getRows()[0]![0]), truncated: false };
    }

    const reader = await conn.runAndReadAll(`SELECT * FROM (${strip(job.sql)}) LIMIT ${L.maxRows + 1}`);
    const names = reader.columnNames();
    const types = reader.columnTypes().map((t) => t.toString());
    const raw = reader.getRows();
    const rows = raw.slice(0, L.maxRows).map((r) => r.map(nativeCell));
    if (JSON.stringify(rows).length > L.maxOutputBytes) return { ok: false, kind: "too_large", reason: "The result is too large to send to the browser. Return fewer columns or summarize first." };
    return {
      ok: true,
      columns: names.map((n, i) => ({ name: n, type: toColumnType(types[i]!), rawType: types[i] })),
      rows,
      truncated: raw.length > L.maxRows,
    };
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 500);
    if (timedOut) return { ok: false, kind: "timeout", reason: `The query took longer than ${Math.round(L.deadlineMs / 1000)} seconds and was stopped.` };
    if (stopped) return { ok: false, kind: "error", reason: "The job was stopped." };
    if (/No space left|ENOSPC|disk is full|Disk full/i.test(msg))
      return { ok: false, kind: "too_large", reason: "This file's processed copy is larger than a server import can hold. Split the file or use a local project." };
    if (/Out of Memory|could not allocate|max_temp_directory_size|temp directory/i.test(msg))
      return { ok: false, kind: "too_large", reason: "This needs more memory or scratch space than a server job allows. Filter or summarize the data first." };
    return { ok: false, kind: "error", reason: msg };
  } finally {
    clearTimeout(timer);
    job.signal?.removeEventListener("abort", onAbort);
    try {
      conn?.closeSync();
    } catch {
      /* already closed */
    }
    try {
      db?.closeSync();
    } catch {
      /* already closed */
    }
  }
}
