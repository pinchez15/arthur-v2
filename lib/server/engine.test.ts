// The server analysis engine (D31): lockdown, guard, limits and parity with the native engine.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { NativeEngine } from "@/lib/engine/native";
import { importSelect } from "@/lib/engine/ingest";
import { ImportOptions } from "@/lib/model/schema";
import { runEngineJob, type EngineJob } from "./engine";

let work: string;
let outside: string;
let parquet: string;

beforeAll(async () => {
  work = mkdtempSync(path.join(os.tmpdir(), "truefield-job-"));
  outside = mkdtempSync(path.join(os.tmpdir(), "truefield-secret-"));
  writeFileSync(path.join(outside, "sentinel.csv"), "secret\nTOP_SECRET_SENTINEL\n");
  parquet = path.join(outside, "derived.parquet");
  const db = await NativeEngine.open();
  await db.run(`COPY (SELECT range AS __rid, range % 10 AS cat, range AS v FROM range(100000)) TO '${parquet}' (FORMAT parquet)`);
  db.close();
});
afterAll(() => {
  rmSync(work, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

const run = (sql: string, extra: Partial<EngineJob> = {}) =>
  runEngineJob({ mode: "query", workDir: work, inputs: [parquet], prelude: [`CREATE VIEW input AS SELECT * FROM read_parquet('${parquet}')`], sql, untrusted: true, ...extra });

describe("server analysis engine", () => {
  it("runs an allowed query over the one stored file it was given", async () => {
    const r = await run("SELECT cat, count(*) AS n FROM input GROUP BY cat ORDER BY cat");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.rows.length).toBe(10);
      expect(r.rows[0]).toEqual([0, 10000]);
    }
  });

  it.each([
    [`SELECT * FROM read_csv('/tmp/x')`],
    ["SELECT 1; SELECT 2"],
    ["COPY (SELECT 1) TO 'leak.csv'"],
    ["ATTACH 'other.duckdb'"],
    ["INSTALL httpfs"],
    ["SET enable_external_access = true"],
    ["SELECT * FROM duckdb_secrets()"],
    ["SELECT * FROM glob('/*')"],
  ])("refuses %s", async (sql) => {
    const r = await run(sql);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.kind).toBe("refused");
    expect(existsSync(path.join(work, "leak.csv"))).toBe(false);
  });

  it("the lockdown blocks other files even for trusted SQL (independent of the guard)", async () => {
    for (const sql of [`SELECT * FROM read_csv('${path.join(outside, "sentinel.csv")}')`, `SELECT * FROM read_parquet('${path.join(outside, "*.parquet")}')`, "SELECT * FROM read_text('/etc/passwd')"]) {
      const r = await run(sql, { untrusted: false });
      expect(r.ok, sql).toBe(false);
      if (!r.ok) expect(r.reason).toMatch(/disabled|Permission/i);
    }
  });

  it("the configuration can't be unlocked by trusted SQL either", async () => {
    const r = await run("SET enable_external_access = true", { untrusted: false });
    expect(r.ok).toBe(false);
  });

  it("interrupts a CPU bomb at the deadline", async () => {
    const t0 = Date.now();
    const r = await run("SELECT count(*) FROM input a, input b, input c WHERE a.v + b.v + c.v > 0", { limits: { deadlineMs: 1500 } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.kind).toBe("timeout");
    expect(Date.now() - t0).toBeLessThan(6000);
  });

  it("stops when the job's signal aborts", async () => {
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 300);
    const r = await run("SELECT count(*) FROM input a, input b, input c WHERE a.v + b.v + c.v > 0", { signal: ac.signal, untrusted: false });
    expect(r.ok).toBe(false);
  });

  it("caps rows and output size", async () => {
    const r = await run("SELECT * FROM input", { limits: { maxRows: 50 } });
    expect(r.ok && r.rows.length === 50 && r.truncated).toBe(true);
    const big = await run("SELECT repeat('x', 10000) AS s FROM input", { limits: { maxOutputBytes: 100_000 } });
    expect(big.ok).toBe(false);
    if (!big.ok) expect(big.kind).toBe("too_large");
  });

  it("a memory bomb that passes the guard is stopped by the memory limit", async () => {
    const bomb = "WITH RECURSIVE r(i, s) AS (SELECT 1, repeat('x', 1024) UNION ALL SELECT i + 1, s || s FROM r WHERE i < 40) SELECT max(length(s)) FROM r";
    const r = await run(bomb, { limits: { memoryMb: 128, deadlineMs: 30000 } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(["too_large", "error"]).toContain(r.kind);
  });

  it("returns exactly what NativeEngine returns, type by type", async () => {
    const sql =
      "SELECT TIMESTAMP '2024-01-02 03:04:05.123456' AS t, TIMESTAMPTZ '2024-01-02 03:04:05.1+00' AS z, DATE '0044-03-15' AS d, 1.25::DECIMAL(5,2) AS dec, 12345678901234567890::HUGEINT AS h, 3::BIGINT AS b, NULL AS n, 'x' AS s, true AS bo";
    const r = await run(sql);
    const e = await NativeEngine.open();
    const n = await e.query(sql);
    e.close();
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.rows).toEqual(n.rows);
      expect(r.columns).toEqual(n.columns);
    }
  });

  it("imports a CSV to Parquet in the work directory, reading only that file", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "truefield-ingest-"));
    const csv = path.join(outside, "survey.csv");
    writeFileSync(csv, "major,score\nMath,90\nBio,85\nMath,70\n");
    const o = ImportOptions.parse({ format: "csv" });
    const r = await runEngineJob({ mode: "ingest", workDir: dir, inputs: [csv], sql: importSelect(csv, o), untrusted: false });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.rowCount).toBe(3);
      expect(r.columns.map((c) => c.name)).toEqual(["major", "score"]);
    }
    expect(existsSync(path.join(dir, "derived.parquet"))).toBe(true);
    // The import SQL can't be pointed at another file.
    const bad = await runEngineJob({ mode: "ingest", workDir: dir, inputs: [csv], sql: importSelect(path.join(outside, "sentinel.csv"), o), untrusted: false });
    expect(bad.ok).toBe(false);
    rmSync(dir, { recursive: true, force: true });
  });

  it("exports a result as CSV inside the work directory", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "truefield-export-"));
    const r = await runEngineJob({ mode: "export", exportFormat: "csv", workDir: dir, inputs: [parquet], prelude: [`CREATE VIEW input AS SELECT * FROM read_parquet('${parquet}')`], sql: "SELECT cat FROM input LIMIT 3", untrusted: true });
    expect(r.ok && r.rowCount === 3).toBe(true);
    expect(existsSync(path.join(dir, "export.csv"))).toBe(true);
    rmSync(dir, { recursive: true, force: true });
  });

  it("reads a stored file over a link that answers HEAD and ranges, as Supabase signed links do", async () => {
    const http = await import("node:http");
    const { readFileSync } = await import("node:fs");
    const bytes = readFileSync(parquet);
    const server = http.createServer((req, res) => {
      if (!req.url?.startsWith("/obj?token=ok")) return res.writeHead(403).end();
      const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "");
      const start = m ? Number(m[1]) : 0;
      const end = m && m[2] ? Number(m[2]) : bytes.length - 1;
      res.writeHead(m ? 206 : 200, { "content-length": String(end - start + 1), "accept-ranges": "bytes", ...(m ? { "content-range": `bytes ${start}-${end}/${bytes.length}` } : {}) });
      res.end(req.method === "HEAD" ? undefined : bytes.subarray(start, end + 1));
    });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/obj?token=ok`;
    try {
      const r = await runEngineJob({ mode: "query", workDir: work, inputs: [url], prelude: [`CREATE VIEW input AS SELECT * FROM read_parquet('${url}')`], sql: "SELECT count(*) FROM input", untrusted: true });
      expect(r.ok ? r.rows[0]![0] : r).toBe(100000);
      // Another link on the same host isn't in the allowed list.
      const other = await runEngineJob({ mode: "query", workDir: work, inputs: [url], prelude: [], sql: `SELECT * FROM read_parquet('${url.replace("ok", "other")}')`, untrusted: false });
      expect(other.ok).toBe(false);
    } finally {
      server.close();
    }
  });
});
