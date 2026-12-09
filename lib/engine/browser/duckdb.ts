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
  replaceTable(staging: string, table: string): Promise<void>;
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

/**
 * DuckDB-Wasm binds an OPFS file only when it is already non-empty, so a new project's file must
 * start as a valid empty DuckDB database. scripts/vendor-duckdb.mjs builds one with the same core
 * version; it's served from /duckdb (and cached by the service worker for offline use).
 */
async function seedOpfsDatabase(base: string, dbName: string) {
  const dir = await navigator.storage.getDirectory();
  const fh = await dir.getFileHandle(`${dbName}.duckdb`, { create: true });
  if ((await fh.getFile()).size > 0) return;
  const res = await fetch(`${base}/empty.duckdb`);
  if (!res.ok) throw new Error(`empty database: HTTP ${res.status}`);
  const w = await fh.createWritable();
  await w.write(await res.arrayBuffer());
  await w.close();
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
  // DuckDB-Wasm only binds an OPFS database file on OPEN when the file is already non-empty, so a
  // new project's database silently lived in memory and was lost on reload. Instead: open in
  // memory, register the OPFS files ourselves, ATTACH the project database and USE it.
  await db.open({ path: ":memory:" });
  let opfsFile: string | null = null;
  if (dbName !== null && typeof navigator !== "undefined" && typeof navigator.storage?.getDirectory === "function") {
    try {
      await seedOpfsDatabase(base, dbName);
      // Register the OPFS handles under plain names: DuckDB rewrites "opfs://" paths inside ATTACH,
      // so a registered opfs:// name never matches and writes get buffered in memory instead.
      const dir = await navigator.storage.getDirectory();
      for (const f of [`${dbName}.duckdb`, `${dbName}.duckdb.wal`]) {
        const h = await dir.getFileHandle(f, { create: true });
        await db.registerFileHandle(f, h, duckdb.DuckDBDataProtocol.BROWSER_FSACCESS, true);
      }
      opfsFile = `${dbName}.duckdb`;
    } catch (e) {
      console.warn("[truefield] OPFS unavailable, using memory:", e instanceof Error ? e.message : String(e));
      opfsFile = null; // e.g. the project is open in another tab, which holds the file
    }
  }
  const conn = await db.connect();
  let persistent = false;
  if (opfsFile) {
    try {
      await conn.query(`ATTACH ${str(opfsFile)} AS project`);
      await conn.query("USE project");
      persistent = true;
    } catch (e) {
      console.warn("[truefield] couldn't attach the project database, using memory:", e);
      persistent = false;
    }
  }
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
  const checkpoint = () => (persistent ? conn.query("CHECKPOINT project").then(() => undefined) : Promise.resolve());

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
    replaceTable: (staging, table) =>
      exclusive(async () => {
        await conn.query("BEGIN");
        try {
          await conn.query(`DROP TABLE IF EXISTS main.${ident(table)}`);
          await conn.query(`DROP TABLE IF EXISTS temp.${ident(table)}`);
          await conn.query(`ALTER TABLE ${ident(staging)} RENAME TO ${ident(table)}`);
          await conn.query("COMMIT");
        } catch (e) {
          await conn.query("ROLLBACK");
          throw e;
        }
        await checkpoint();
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

