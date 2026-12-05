#!/usr/bin/env node
// Vendors DuckDB-Wasm bundles and pinned extensions into public/duckdb so the browser never fetches
// from a third party at runtime (local mode works offline; PRD §7.1, §9). Also pre-installs the native
// extensions the server sandbox needs, because the sandbox has no network. Run by predev/prebuild.
import { copyFileSync, existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const DIST = path.join(ROOT, "node_modules/@duckdb/duckdb-wasm/dist");
const OUT = path.join(ROOT, "public/duckdb");
const VERSION = "v1.5.4";
const EXTS = ["parquet", "json", "excel"];

mkdirSync(OUT, { recursive: true });
for (const f of ["duckdb-mvp.wasm", "duckdb-eh.wasm", "duckdb-browser-mvp.worker.js", "duckdb-browser-eh.worker.js"]) {
  const dst = path.join(OUT, f);
  if (!existsSync(dst)) copyFileSync(path.join(DIST, f), dst);
}

const manifest = {};
for (const platform of ["wasm_eh", "wasm_mvp"]) {
  const dir = path.join(OUT, "extensions", VERSION, platform);
  mkdirSync(dir, { recursive: true });
  for (const e of EXTS) {
    const file = path.join(dir, `${e}.duckdb_extension.wasm`);
    if (!existsSync(file)) {
      const url = `https://extensions.duckdb.org/${VERSION}/${platform}/${e}.duckdb_extension.wasm`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      writeFileSync(file, Buffer.from(await res.arrayBuffer()));
      console.log(`vendored ${platform}/${e}`);
    }
    manifest[`${platform}/${e}`] = createHash("sha256").update(readFileSync(file)).digest("hex");
  }
}
writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify({ version: VERSION, sha256: manifest }, null, 2));

// Native extensions for the server sandbox (no network inside it).
const extDir = path.join(ROOT, ".data/duckdb-ext");
if (!existsSync(path.join(extDir, VERSION))) {
  const { DuckDBInstance } = await import("@duckdb/node-api");
  const db = await DuckDBInstance.create(":memory:", { extension_directory: extDir });
  const c = await db.connect();
  for (const e of EXTS) await c.run(`INSTALL ${e}`);
  console.log(`installed native extensions into ${path.relative(ROOT, extDir)}`);
}

// A valid empty database for new local projects. DuckDB-Wasm only binds an OPFS file that is
// already non-empty, so the browser writes these bytes into a new project's OPFS file first.
const empty = path.join(OUT, "empty.duckdb");
if (!existsSync(empty)) {
  const { DuckDBInstance } = await import("@duckdb/node-api");
  const db = await DuckDBInstance.create(empty);
  const c = await db.connect();
  await c.run("CHECKPOINT");
  c.closeSync?.();
  db.closeSync?.();
  console.log(`wrote ${path.relative(ROOT, empty)}`);
}
