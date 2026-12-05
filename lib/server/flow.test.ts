// Server mode end to end at the service layer: the same calls the API routes make.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const root = mkdtempSync(path.join(os.tmpdir(), "arthur-flow-"));
process.env.DATABASE_URL ??= "postgres://postgres@localhost:54329/arthur_test";
process.env.ARTHUR_FS_STORAGE = path.join(root, "storage");
process.env.ARTHUR_CACHE_DIR = path.join(root, "cache");
process.env.ARTHUR_WORK_DIR = path.join(root, "work");
process.env.ARTHUR_PART_SIZE = String(5 * 1024 * 1024);
process.env.ARTHUR_QUOTA_BYTES = String(20 * 1024 * 1024);

const { emptyProject } = await import("@/lib/model/schema");
const svc = await import("./service");
const { runIngest, runProjectQuery, runPurges } = await import("./worker");
const { fsStorage, keys } = await import("./storage");
const { destinationLabel, limits } = await import("./config");
const { asService, closeDb } = await import("./db");

const A = "user_flow_a";
const B = "user_flow_b";
const W = "user_flow.w|eird";
const csv = Buffer.from(["major,score", ...Array.from({ length: 300 }, (_, i) => `${["Math", "Bio", "Econ"][i % 3]},${50 + (i % 50)}`)].join("\n"));
let pid = "";

beforeAll(async () => {
  await asService(async (tx) => {
    await tx`DELETE FROM public.projects WHERE owner IN (${A}, ${B}, ${W})`;
    await tx`DELETE FROM public.accounts WHERE owner IN (${A}, ${B}, ${W})`;
  });
  pid = emptyProject("Server flow", "server").id;
});
afterAll(async () => {
  await asService((tx) => tx`DELETE FROM public.projects WHERE owner IN (${A}, ${B})`);
  await closeDb();
  rmSync(root, { recursive: true, force: true });
});

const consent = (size: number, fileName = "survey.csv") => ({ destination: destinationLabel(), size, retentionDays: limits().retentionDays, fileName, acceptedAt: Date.now() });
const options = { format: "csv" as const, header: true, nullValues: [], types: {} };

describe("server mode flow", () => {
  it("creates a project and lists it for its owner only", async () => {
    const p = emptyProject("Server flow", "server", pid);
    await svc.createProject(A, p);
    expect((await svc.listProjects(A)).map((s) => s.id)).toContain(pid);
    expect((await svc.listProjects(B)).map((s) => s.id)).not.toContain(pid);
    await expect(svc.getProject(B, pid)).rejects.toMatchObject({ status: 404 });
  });

  it("refuses an upload whose consent doesn't match the file", async () => {
    await expect(svc.startUpload(A, pid, { fileName: "survey.csv", size: csv.length, name: "survey", options, consent: { ...consent(csv.length), size: 1 } })).rejects.toMatchObject({ status: 400 });
    await expect(svc.startUpload(A, pid, { fileName: "survey.csv", size: csv.length, name: "survey", options, consent: { ...consent(csv.length), acceptedAt: Date.now() - 3_600_000 } })).rejects.toMatchObject({ status: 400 });
  });

  it("enforces the storage quota before any bytes move", async () => {
    const big = 25 * 1024 * 1024;
    await expect(svc.startUpload(A, pid, { fileName: "big.csv", size: big, name: "big", options, consent: consent(big, "big.csv") })).rejects.toMatchObject({ status: 413 });
  });

  it("uploads, ingests in the sandbox and queries in the sandbox", async () => {
    const plan = await svc.startUpload(A, pid, { fileName: "survey.csv", size: csv.length, name: "survey", options, consent: consent(csv.length) });
    expect(plan.partsTotal).toBe(1);
    // Another user can't get a grant for this upload.
    await expect(svc.grantPart(B, plan.uploadId, 1, "http://x")).rejects.toMatchObject({ status: 404 });
    // Completing before the bytes arrive is refused.
    await expect(svc.completeUpload(A, plan.uploadId)).rejects.toMatchObject({ status: 409 });

    const grant = await svc.grantPart(A, plan.uploadId, 1, "http://localhost");
    const token = new URL(grant.url).searchParams.get("t")!;
    const { verifyPartToken } = await import("./storage");
    const g = verifyPartToken(token)!;
    await fsStorage(process.env.ARTHUR_FS_STORAGE!).writePart(g.multipartId, g.part, csv);

    const { jobId } = await svc.completeUpload(A, plan.uploadId);
    expect((await svc.getJob(A, jobId)).status).toBe("queued");
    await expect(svc.getJob(B, jobId)).rejects.toMatchObject({ status: 404 });
    expect(await runIngest(jobId)).toBe(true);
    const job = await svc.getJob(A, jobId);
    expect(job).toMatchObject({ status: "done", result: { rowCount: 300 } });

    const { project } = await svc.getProject(A, pid);
    const src = project.sources.find((s) => s.id === plan.sourceId)!;
    expect(src).toMatchObject({ status: "ready", rowCount: 300, stored: true });
    expect(project.datasets.some((d) => d.base.kind === "source" && d.base.sourceId === src.id)).toBe(true);

    const r = await runProjectQuery(A, pid, `SELECT major, avg(score)::DOUBLE AS m FROM ${src.table} GROUP BY 1 ORDER BY 1`);
    expect(r.rows.map((x) => x[0])).toEqual(["Bio", "Econ", "Math"]);
    await expect(runProjectQuery(B, pid, `SELECT count(*) FROM ${src.table}`)).rejects.toMatchObject({ status: 404 });
    await expect(runProjectQuery(A, pid, "SELECT * FROM read_csv('/etc/passwd')")).rejects.toMatchObject({ status: 400 });
  });

  it("runs the query on the worker process when ARTHUR_WORKER_URL is set", async () => {
    const { spawn } = await import("node:child_process");
    const port = 18000 + Math.floor(Math.random() * 1000);
    const token = "test-token-" + Math.random().toString(36).slice(2);
    const child = spawn(process.execPath, ["--import", "./scripts/ts-register.mjs", "server/worker/run.ts", "--no-poll"], {
      env: { ...process.env, PORT: String(port), ARTHUR_WORKER_TOKEN: token },
      stdio: ["ignore", "pipe", "pipe"],
    });
    try {
      await new Promise<void>((ok, fail) => {
        const t = setTimeout(() => fail(new Error("worker did not start")), 20_000);
        child.stdout!.on("data", (d: Buffer) => /listening/.test(String(d)) && (clearTimeout(t), ok()));
        child.on("exit", (c) => fail(new Error(`worker exited ${c}`)));
      });
      process.env.ARTHUR_WORKER_URL = `http://127.0.0.1:${port}`;
      process.env.ARTHUR_WORKER_TOKEN = token;
      const { queryProject } = await import("./query");
      const { project } = await svc.getProject(A, pid);
      const table = project.sources[0]!.table;
      const r = await queryProject(A, pid, `SELECT count(*) AS n FROM ${table}`);
      expect(r.rows[0]![0]).toBe(300);
      // The worker still enforces ownership and the sandbox.
      await expect(queryProject(B, pid, `SELECT count(*) FROM ${table}`)).rejects.toMatchObject({ status: 404 });
      await expect(queryProject(A, pid, "SELECT * FROM read_csv('/etc/passwd')")).rejects.toMatchObject({ status: 400 });
      // A caller without the token gets nothing.
      const bad = await fetch(`http://127.0.0.1:${port}/query`, { method: "POST", body: "{}" });
      expect(bad.status).toBe(404);
    } finally {
      delete process.env.ARTHUR_WORKER_URL;
      delete process.env.ARTHUR_WORKER_TOKEN;
      child.kill();
    }
  }, 60_000);

  it("rejects a stale save and keeps server-owned sources", async () => {
    const { project, version } = await svc.getProject(A, pid);
    const renamed = { ...project, name: "Renamed", sources: [] };
    const { version: v2 } = await svc.saveProject(A, pid, renamed, version);
    expect(v2).toBe(version + 1);
    await expect(svc.saveProject(A, pid, renamed, version)).rejects.toMatchObject({ status: 409 });
    const after = await svc.getProject(A, pid);
    expect(after.project.name).toBe("Renamed");
    expect(after.project.sources.length).toBe(1);
  });

  it("a project deleted while its upload is queued publishes nothing", async () => {
    const p2 = emptyProject("In flight", "server");
    await svc.createProject(A, p2);
    const plan = await svc.startUpload(A, p2.id, { fileName: "survey.csv", size: csv.length, name: "survey", options, consent: consent(csv.length) });
    const g = (await import("./storage")).verifyPartToken(new URL((await svc.grantPart(A, plan.uploadId, 1, "http://localhost")).url).searchParams.get("t")!)!;
    await fsStorage(process.env.ARTHUR_FS_STORAGE!).writePart(g.multipartId, g.part, csv);
    const { jobId } = await svc.completeUpload(A, plan.uploadId);
    await svc.deleteProject(A, p2.id);
    await expect(runIngest(jobId)).resolves.toBeTypeOf("boolean");
    await expect(svc.getProject(A, p2.id)).rejects.toMatchObject({ status: 404 });
    expect(existsSync(path.join(process.env.ARTHUR_FS_STORAGE!, "objects", "u", A, p2.id))).toBe(false);
  });

  it("a delete queues a durable purge that also sweeps files written after it", async () => {
    const p3 = emptyProject("Purge me", "server");
    await svc.createProject(W, p3);
    const store = fsStorage(process.env.ARTHUR_FS_STORAGE!);
    const prefix = keys.project(W, p3.id);
    const file = path.join(root, "late.bin");
    (await import("node:fs")).writeFileSync(file, "x");
    await store.upload(`${prefix}src_x/late/source.duckdb`, file);
    await svc.deleteProject(W, p3.id);
    const [row] = await asService((tx) => tx<{ prefix: string; done_at: Date | null }[]>`SELECT prefix, done_at FROM public.purges WHERE project_id = ${p3.id}`);
    // The SQL trigger and the TypeScript key builder agree, even for an owner id with odd characters.
    expect(row).toMatchObject({ prefix, done_at: null });
    // A late ingest attempt uploads after the delete; the next sweep removes it and settles the purge.
    await store.upload(`${prefix}src_x/late/source.duckdb`, file);
    expect(existsSync(path.join(process.env.ARTHUR_FS_STORAGE!, "objects", prefix))).toBe(true);
    await runPurges({ settleMs: 0, everyMs: 0 });
    expect(existsSync(path.join(process.env.ARTHUR_FS_STORAGE!, "objects", prefix))).toBe(false);
    const [after] = await asService((tx) => tx<{ done_at: Date | null }[]>`SELECT done_at FROM public.purges WHERE project_id = ${p3.id}`);
    expect(after!.done_at).not.toBeNull();
  });

  it("deletes the project, its rows and its stored files", async () => {
    const objects = path.join(process.env.ARTHUR_FS_STORAGE!, "objects", "u", A, pid);
    expect(existsSync(objects)).toBe(true);
    await expect(svc.deleteProject(B, pid)).rejects.toMatchObject({ status: 404 });
    await svc.deleteProject(A, pid);
    expect(existsSync(objects)).toBe(false);
    expect((await svc.listProjects(A)).map((s) => s.id)).not.toContain(pid);
  });
});
