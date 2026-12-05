"use client";
// Local-mode engine: DuckDB-Wasm, running in its own Web Worker (PRD §7.2, §9).
// Bundles and extensions are served from our own origin (/duckdb), never a CDN.
import * as duckdb from "@duckdb/duckdb-wasm";
import type { Column, ImportOptions } from "@/lib/model/schema";
import { arrowToResult } from "@/lib/engine/arrow";
import type { QueryResult } from "@/lib/engine/result";
import { extensionFor, importSql, previewSql } from "@/lib/engine/ingest";
import { checkSerialized, precheck, serializeProbe } from "@/lib/query/guard";
import { ident, RID, str } from "@/lib/query/sql";

export interface BrowserEngine {
  query(sql: string, opts?: { signal?: AbortSignal }): Promise<QueryResult>;
  /** User-authored SQL: shape-checked first. */
  queryUntrusted(sql: string, opts?: { signal?: AbortSignal }): Promise<QueryResult>;
  preview(file: File, o: ImportOptions): Promise<QueryResult>;
  importFile(file: File, table: string, o: ImportOptions, opts?: { temp?: boolean }): Promise<{ columns: Column[]; rowCount: number }>;
  dropTable(table: string): Promise<void>;
  hasTable(table: string): Promise<boolean>;
  exportParquet(table: string): Promise<Uint8Array>;
  exportCsv(sql: string): Promise<Uint8Array>;
  exportParquetQuery(sql: string): Promise<Uint8Array>;
  importParquetBuffer(table: string, buf: Uint8Array): Promise<void>;
  persistent: boolean;
  bundle: "eh" | "mvp";
}

let enginePromise: Promise<BrowserEngine> | null = null;
let currentDb: string | null = null;

export function getBrowserEngine(dbName: string): Promise<BrowserEngine> {
  if (enginePromise && currentDb === dbName) return enginePromise;
  currentDb = dbName;
  enginePromise = create(dbName).catch((e) => {
    enginePromise = null;
    throw e;
  });
  return enginePromise;
}

let previewPromise: Promise<BrowserEngine> | null = null;

/** A separate in-memory engine for previewing files in server projects: nothing is persisted. */
export function getPreviewEngine(): Promise<BrowserEngine> {
  previewPromise ??= create(null).catch((e) => {
    previewPromise = null;
    throw e;
  });
  return previewPromise;
}

async function create(dbName: string | null): Promise<BrowserEngine> {
  const base = `${location.origin}/duckdb`;
  const bundles: duckdb.DuckDBBundles = {
    mvp: { mainModule: `${base}/duckdb-mvp.wasm`, mainWorker: `${base}/duckdb-browser-mvp.worker.js` },
    eh: { mainModule: `${base}/duckdb-eh.wasm`, mainWorker: `${base}/duckdb-browser-eh.worker.js` },
  };
  const bundle = await duckdb.selectBundle(bundles);
  const worker = new Worker(bundle.mainWorker!);
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);

  // Persist in the origin-private file system when available; otherwise in memory with a warning.
  let persistent = false;
  try {
    if (dbName === null) await db.open({ path: ":memory:" });
    else if (typeof navigator !== "undefined" && typeof navigator.storage?.getDirectory === "function") {
      await db.open({ path: `opfs://${dbName}.duckdb`, accessMode: duckdb.DuckDBAccessMode.READ_WRITE });
      persistent = true;
    }
  } catch {
    await db.open({ path: ":memory:" });
  }
  const conn = await db.connect();
  await conn.query(`SET custom_extension_repository = ${str(`${base}/extensions`)}`);
  await conn.query("SET autoinstall_known_extensions = false");
  await conn.query("SET autoload_known_extensions = false");
  const loaded = new Set<string>();
  const ensureExt = async (e: string | null) => {
    if (!e || loaded.has(e)) return;
    await conn.query(`INSTALL ${e}`);
    await conn.query(`LOAD ${e}`);
    loaded.add(e);
  };

  let serial = Promise.resolve();
  const exclusive = <T,>(fn: () => Promise<T>): Promise<T> => {
    const run = serial.then(fn, fn);
    serial = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  const query = (sql: string, opts?: { signal?: AbortSignal }) =>
    exclusive(async () => {
      if (opts?.signal?.aborted) throw new DOMException("Query no longer needed", "AbortError");
      const t0 = performance.now();
      const r = arrowToResult(await conn.query(sql));
      return { ...r, ms: Math.round(performance.now() - t0) };
    });
  const checkpoint = () => (persistent ? conn.query("CHECKPOINT").then(() => undefined) : Promise.resolve());

  return {
    persistent,
    bundle: bundle.mainModule.includes("-eh") ? "eh" : "mvp",
    query,
    async queryUntrusted(sql, opts) {
      const pre = precheck(sql);
      if (!pre.ok) throw new Error(pre.reason);
      const probe = await query(serializeProbe(sql), opts);
      const g = checkSerialized(String(probe.rows[0]![0]));
      if (!g.ok) throw new Error(g.reason);
      return query(sql, opts);
    },
    preview: (file, o) =>
      exclusive(async () => {
        await ensureExt(extensionFor(o.format));
        const name = `preview_${Date.now()}_${file.name.replace(/[^\w.]/g, "_")}`;
        await db.registerFileHandle(name, file, duckdb.DuckDBDataProtocol.BROWSER_FILEREADER, true);
        try {
          return arrowToResult(await conn.query(previewSql(name, o)));
        } finally {
          await db.dropFile(name);
        }
      }),
    importFile: (file, table, o, opts) =>
      exclusive(async () => {
        await ensureExt(extensionFor(o.format));
        const name = `import_${table}_${file.name.replace(/[^\w.]/g, "_")}`;
        await db.registerFileHandle(name, file, duckdb.DuckDBDataProtocol.BROWSER_FILEREADER, true);
        try {
          await conn.query(`DROP TABLE IF EXISTS ${opts?.temp ? "main" : "temp"}.${ident(table)}`);
          await conn.query(importSql(table, name, o, opts));
          const cols = arrowToResult(await conn.query(`SELECT * EXCLUDE (${ident(RID)}) FROM ${ident(table)} LIMIT 0`)).columns;
          const n = arrowToResult(await conn.query(`SELECT count(*) FROM ${ident(table)}`)).rows[0]![0];
          await checkpoint();
          return { columns: cols, rowCount: Number(n) };
        } finally {
          await db.dropFile(name);
        }
      }),
    dropTable: (table) =>
      exclusive(async () => {
        await conn.query(`DROP TABLE IF EXISTS ${ident(table)}`);
        await checkpoint();
      }),
    exportParquet: (table) =>
      exclusive(async () => {
        await ensureExt("parquet");
        const name = `export_${table}_${Date.now()}.parquet`;
        await conn.query(`COPY (SELECT * FROM ${ident(table)} ORDER BY ${ident(RID)}) TO ${str(name)} (FORMAT parquet, COMPRESSION zstd)`);
        try {
          return await db.copyFileToBuffer(name);
        } finally {
          await db.dropFile(name);
        }
      }),
    exportCsv: (sql) =>
      exclusive(async () => {
        const name = `export_${Date.now()}.csv`;
        await conn.query(`COPY (${sql}) TO ${str(name)} (FORMAT csv, HEADER true)`);
        try {
          return await db.copyFileToBuffer(name);
        } finally {
          await db.dropFile(name);
        }
      }),
    exportParquetQuery: (sql) =>
      exclusive(async () => {
        await ensureExt("parquet");
        const name = `export_${Date.now()}.parquet`;
        await conn.query(`COPY (${sql}) TO ${str(name)} (FORMAT parquet, COMPRESSION zstd)`);
        try {
          return await db.copyFileToBuffer(name);
        } finally {
          await db.dropFile(name);
        }
      }),
    importParquetBuffer: (table, buf) =>
      exclusive(async () => {
        await ensureExt("parquet");
        const name = `restore_${table}.parquet`;
        await db.registerFileBuffer(name, buf);
        try {
          await conn.query(`CREATE OR REPLACE TABLE ${ident(table)} AS SELECT * FROM read_parquet(${str(name)})`);
          await checkpoint();
        } finally {
          await db.dropFile(name);
        }
      }),
    hasTable: async (table) => {
      const r = await query(`SELECT count(*) FROM duckdb_tables() WHERE table_name = ${str(table)}`);
      return Number(r.rows[0]![0]) > 0;
    },
  };
}

