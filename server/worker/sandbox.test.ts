import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { NativeEngine } from "@/lib/engine/native";
import { runSandboxed } from "./sandbox";

let jobDir: string;
let outside: string;
let srcFile: string;

beforeAll(async () => {
  jobDir = mkdtempSync(path.join(os.tmpdir(), "arthur-job-"));
  outside = mkdtempSync(path.join(os.tmpdir(), "arthur-secret-"));
  writeFileSync(path.join(outside, "sentinel.csv"), "secret\nTOP_SECRET_SENTINEL\n");
  srcFile = path.join(jobDir, "source.duckdb");
  const db = await NativeEngine.open(srcFile);
  await db.run("CREATE TABLE src AS SELECT range AS __rid, range % 10 AS cat, range AS v FROM range(100000)");
  db.close();
  process.env.ARTHUR_TEST_SECRET = "do-not-leak";
});
afterAll(() => {
  rmSync(jobDir, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

const run = (sql: string, extra: Partial<Parameters<typeof runSandboxed>[0]> = {}) =>
  runSandboxed({ jobDir, attach: { s1: srcFile }, prelude: ["CREATE VIEW input AS SELECT * FROM s1.src"], sql, untrusted: true, ...extra });

describe("sandboxed query execution", () => {
  it("runs an allowed query against the attached, read-only source", async () => {
    const r = await run("SELECT cat, count(*) AS n FROM input GROUP BY cat ORDER BY cat");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.rows.length).toBe(10);
      expect(r.rows[0]).toEqual([0, 10000]);
      expect(r.diagnostics.envKeys).toBe(0);
    }
  });

  it.each([
    [`SELECT * FROM read_csv('${"/tmp/x"}')`, "refused"],
    ["SELECT 1; SELECT 2", "refused"],
    ["COPY (SELECT 1) TO 'leak.csv'", "refused"],
    ["ATTACH 'other.duckdb'", "refused"],
    ["INSTALL httpfs", "refused"],
    ["SET enable_external_access = true", "refused"],
    ["DELETE FROM s1.src", "refused"],
  ])("refuses %s", async (sql, kind) => {
    const r = await run(sql);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.kind).toBe(kind);
    expect(existsSync(path.join(jobDir, "leak.csv"))).toBe(false);
  });

  it("engine lockdown blocks file access even when the shape check is bypassed (trusted path)", async () => {
    // Independent layer: even "trusted" SQL cannot read outside after lockdown.
    const r = await run(`SELECT * FROM read_csv('${path.join(outside, "sentinel.csv")}')`, { untrusted: false });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/disabled|Permission/i);
  });

  it("the attached source is read-only", async () => {
    const r = await run("SELECT 1", { untrusted: false, prelude: ["CREATE VIEW input AS SELECT * FROM s1.src", "INSERT INTO s1.src VALUES (1, 1, 1)"] });
    expect(r.ok).toBe(false);
  });

  it("refuses attachments outside the job directory", () => {
    expect(() => runSandboxed({ jobDir, attach: { s2: path.join(outside, "x.duckdb") }, prelude: [], sql: "SELECT 1", untrusted: true })).toThrow(/inside the job directory/);
  });

  it("kills a CPU bomb at the deadline", async () => {
    const t0 = Date.now();
    const r = await run("SELECT count(*) FROM input a, input b, input c WHERE a.v + b.v + c.v > 0", { limits: { deadlineMs: 1500 } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.kind).toBe("timeout");
    expect(Date.now() - t0).toBeLessThan(5000);
  });

  it("caps rows and output size", async () => {
    const r = await run("SELECT * FROM input", { limits: { maxRows: 50 } });
    expect(r.ok && r.rows.length === 50 && r.truncated).toBe(true);
    const big = await run("SELECT repeat('x', 10000) AS s FROM input", { limits: { maxOutputBytes: 100_000 } });
    expect(big.ok).toBe(false);
    if (!big.ok) expect(big.kind).toBe("too_large");
  });

  it("a memory bomb that passes the SQL guard fails on memory, not on the guard", async () => {
    // No table functions, so the guard lets it through; the string doubles until memory runs out.
    const bomb = "WITH RECURSIVE r(i, s) AS (SELECT 1, repeat('x', 1024) UNION ALL SELECT i + 1, s || s FROM r WHERE i < 40) SELECT max(length(s)) FROM r";
    const { serializeProbe, checkSerialized } = await import("@/lib/query/guard");
    const { NativeEngine } = await import("@/lib/engine/native");
    const probe = await NativeEngine.open();
    const json = (await probe.query(serializeProbe(bomb))).rows[0]![0] as string;
    probe.close();
    expect(checkSerialized(json).ok).toBe(true);
    const r = await run(bomb, { limits: { memoryMb: 128, deadlineMs: 30000 } });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      // Stopped by a memory control: DuckDB's own limit ("error" with its OOM text) or an external
      // SIGKILL ("killed"). A refusal, a timeout or a generic crash does not pass.
      expect(["error", "killed"]).toContain(r.kind);
      if (r.kind === "error") expect(r.reason).toMatch(/Out of Memory|memory limit|could not allocate/i);
    }
  });

  it("returns exactly what NativeEngine returns, type by type", async () => {
    const sql = "SELECT TIMESTAMP '2024-01-02 03:04:05.123456' AS t, TIMESTAMP_NS '2024-01-02 03:04:05.123456789' AS tn, TIMESTAMPTZ '2024-01-02 03:04:05.1+00' AS z, DATE '0044-03-15' AS d, 1.25::DECIMAL(5,2) AS dec, 12345678901234567890::HUGEINT AS h, 3::BIGINT AS b, NULL AS n, 'x' AS s, true AS bo";
    const r = await run(sql);
    const { NativeEngine } = await import("@/lib/engine/native");
    const e = await NativeEngine.open();
    const n = await e.query(sql);
    e.close();
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.rows).toEqual(n.rows);
      expect(r.columns).toEqual(n.columns);
    }
  });

  it("the startup boundary check fails a wrapper that contains nothing", async () => {
    const { checkSandboxBoundary } = await import("./sandbox");
    const passThrough = path.join(jobDir, "pass-through.sh");
    writeFileSync(passThrough, '#!/bin/sh\nexec "$@"\n', { mode: 0o755 });
    const cacheDir = mkdtempSync(path.join(os.tmpdir(), "arthur-cache-"));
    const problems = await checkSandboxBoundary({ wrapper: passThrough, jobDir, cacheDir });
    expect(problems.some((p) => /allocate/.test(p))).toBe(true);
    expect(problems.some((p) => /outside its job directory/.test(p))).toBe(true);
    expect(problems.some((p) => /read the worker cache/.test(p))).toBe(true);
    expect(await checkSandboxBoundary({ wrapper: "", jobDir })).toEqual(["SANDBOX_WRAPPER is not set"]);
    rmSync(cacheDir, { recursive: true, force: true });
  }, 60_000);

  it("the boundary check passes a wrapper that contains every probe, and fails one that breaks queries", async () => {
    const { checkSandboxBoundary } = await import("./sandbox");
    const cacheDir = mkdtempSync(path.join(os.tmpdir(), "arthur-cache-"));
    // A stand-in for the Linux wrapper: a preload that refuses network, writes outside the job
    // directory, the cache, and allocations past the limit, the way bwrap and the cgroup do.
    const preload = path.join(jobDir, "contain.cjs");
    writeFileSync(
      preload,
      `const fs=require('fs'),net=require('net'),path=require('path');const cwd=process.cwd()+path.sep;const cache=${JSON.stringify(cacheDir)};
const inside=(p)=>path.resolve(String(p)).startsWith(cwd);
for(const k of ['writeFileSync','mkdirSync']){const o=fs[k];fs[k]=function(p,...a){if(!inside(p))throw new Error('EROFS');return o.call(this,p,...a)}}
const rd=fs.readdirSync;fs.readdirSync=function(p,...a){if(path.resolve(String(p)).startsWith(cache))throw new Error('ENOENT');return rd.call(this,p,...a)};
net.connect=function(){const s=new net.Socket();setImmediate(()=>s.emit('error',new Error('ENETUNREACH')));return s};
let used=0;const alloc=Buffer.alloc;Buffer.alloc=function(n,...a){used+=n;if(used>256*1024*1024)throw new RangeError('limit');return alloc.call(this,n,...a)};`,
    );
    const contain = path.join(jobDir, "contain.sh");
    writeFileSync(contain, `#!/bin/sh\nn="$1"; shift\nexec "$n" --require ${preload} "$@"\n`, { mode: 0o755 });
    expect(await checkSandboxBoundary({ wrapper: contain, jobDir, cacheDir })).toEqual([]);
    // Containing everything by breaking everything doesn't pass: the real query must still run.
    const broken = path.join(jobDir, "broken.sh");
    writeFileSync(broken, `#!/bin/sh\nn="$1"; shift\ncase "$*" in *sandbox-child*) exit 1;; esac\nexec "$n" --require ${preload} "$@"\n`, { mode: 0o755 });
    expect((await checkSandboxBoundary({ wrapper: broken, jobDir, cacheDir })).some((p) => /real query can.t run/.test(p))).toBe(true);
    rmSync(cacheDir, { recursive: true, force: true });
  }, 90_000);

  it("caps the total scratch a job writes, across files", async () => {
    const { jobBytes } = await import("./sandbox");
    const d = mkdtempSync(path.join(os.tmpdir(), "arthur-scratch-"));
    writeFileSync(path.join(d, "a"), Buffer.alloc(1000));
    writeFileSync(path.join(d, "input.duckdb"), Buffer.alloc(5000));
    expect(jobBytes(d, new Set([path.join(d, "input.duckdb")]))).toBe(1000);
    rmSync(d, { recursive: true, force: true });
  });

  it("a production worker can't opt out of the wrapper", async () => {
    const { requiresWrapper } = await import("./sandbox");
    const env = { ...process.env };
    try {
      Object.assign(process.env, { NODE_ENV: "production", ARTHUR_ALLOW_UNWRAPPED_SANDBOX: "1" });
      expect(requiresWrapper()).toBe(true);
    } finally {
      process.env = env;
    }
  });

  it("refuses to run without the OS wrapper when one is required", async () => {
    process.env.ARTHUR_REQUIRE_SANDBOX_WRAPPER = "1";
    try {
      const r = await run("SELECT 1");
      expect(r).toMatchObject({ ok: false, kind: "error" });
    } finally {
      delete process.env.ARTHUR_REQUIRE_SANDBOX_WRAPPER;
    }
  });
});

describe("sandboxed ingest", () => {
  const ext = path.resolve(".data/duckdb-ext");
  it("parses a file inside the job dir into a new database", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "arthur-ingest-"));
    try {
      writeFileSync(path.join(dir, "original.csv"), "name,score\nAda,91\nGrace,88\n");
      const { importSql } = await import("@/lib/engine/ingest");
      const r = await runSandboxed({
        jobDir: dir, mode: "ingest", database: path.join(dir, "source.duckdb"), extensionDir: ext, attach: {}, prelude: [], untrusted: false,
        sql: importSql("src_x", path.join(dir, "original.csv"), { format: "csv", header: true, nullValues: [], types: {} }),
      });
      expect(r.ok ? "ok" : r.reason).toBe("ok");
      if (r.ok) {
        expect(r.rowCount).toBe(2);
        expect(r.columns.map((c) => c.name)).toEqual(["name", "score"]);
      }
      const back = await runSandboxed({ jobDir: dir, attach: { s0: path.join(dir, "source.duckdb") }, prelude: ['CREATE VIEW src_x AS SELECT * FROM s0.src_x'], sql: "SELECT max(score) FROM src_x", untrusted: true });
      expect(back.ok && back.rows[0]![0]).toBe(91);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuses to read a file outside the job dir", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "arthur-ingest-"));
    try {
      const { importSql } = await import("@/lib/engine/ingest");
      const r = await runSandboxed({
        jobDir: dir, mode: "ingest", database: path.join(dir, "source.duckdb"), attach: {}, prelude: [], untrusted: false,
        sql: importSql("src_x", path.join(outside, "sentinel.csv"), { format: "csv", header: true, nullValues: [], types: {} }),
      });
      expect(r.ok).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
