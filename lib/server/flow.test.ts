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
const { runIngest, runProjectQuery, runPurges, runLifecycle, evictStaleCache } = await import("./worker");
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

  it("resumes a pending upload of the same file, with the stored parts reported", async () => {
    const start = (fileKey: string) => svc.startUpload(A, pid, { fileName: "again.csv", size: csv.length, name: "again", options, consent: consent(csv.length, "again.csv"), fileKey });
    const first = await start("key-1");
    expect(first.partsDone).toEqual([]);
    const g = (await import("./storage")).verifyPartToken(new URL((await svc.grantPart(A, first.uploadId, 1, "http://localhost")).url).searchParams.get("t")!)!;
    await fsStorage(process.env.ARTHUR_FS_STORAGE!).writePart(g.multipartId, g.part, csv);
    const again = await start("key-1");
    expect(again).toMatchObject({ uploadId: first.uploadId, sourceId: first.sourceId, partsDone: [1] });
    // A different file with the same name and size starts fresh.
    const other = await start("key-2");
    expect(other.uploadId).not.toBe(first.uploadId);
    await svc.abortUpload(A, first.uploadId);
    await svc.abortUpload(A, other.uploadId);
  });

  it("resume near the quota: the reservation carries over, and only exact-length parts count", async () => {
    const size = 5 * 1024 * 1024 + 1000; // two parts at the 5 MiB test part size
    const file = { name: "near-quota.csv", key: "key-near" };
    const start = () => svc.startUpload(A, pid, { fileName: file.name, size, name: "near", options, consent: consent(size, file.name), fileKey: file.key });
    const first = await start();
    expect(first.partsTotal).toBe(2);
    const st = fsStorage(process.env.ARTHUR_FS_STORAGE!);
    const grant = async (n: number) => (await import("./storage")).verifyPartToken(new URL((await svc.grantPart(A, first.uploadId, n, "http://localhost")).url).searchParams.get("t")!)!;
    const g1 = await grant(1);
    expect(g1.size).toBe(5 * 1024 * 1024);
    expect((await grant(2)).size).toBe(1000);
    await st.writePart(g1.multipartId, 1, Buffer.alloc(g1.size, 97), g1.size);
    // Storage holding a short part 2 (written outside a grant) must not count as done.
    await st.writePart(g1.multipartId, 2, Buffer.alloc(10, 97));

    // A fresh file this size wouldn't fit any more, but this one is already reserved.
    // A fresh file this size wouldn't fit; the plan lists the open upload so the browser can resume it.
    const plan = await svc.planUpload(A, pid, size);
    expect(plan.fits).toBe(false);
    expect(plan.open).toContainEqual({ name: file.name, size, key: file.key });
    // Another user's plan for the project shows nothing.
    await expect(svc.planUpload(B, pid, size)).rejects.toMatchObject({ status: 404 });
    const again = await start();
    expect(again).toMatchObject({ uploadId: first.uploadId, partsDone: [1] });
    await svc.abortUpload(A, first.uploadId);
  });

  it("scales the part size so any allowed file fits in S3's part limit", () => {
    expect(svc.partSizeFor(10 * 1024 * 1024, 16 * 1024 * 1024)).toBe(16 * 1024 * 1024);
    const big = 500 * 1024 ** 3;
    expect(Math.ceil(big / svc.partSizeFor(big, 16 * 1024 * 1024))).toBeLessThanOrEqual(9_000);
  });

  it("a forged ingest job can't pull another user's upload into a project", async () => {
    // B uploads into B's own project.
    const pb = emptyProject("B's project", "server");
    await svc.createProject(B, pb);
    const plan = await svc.startUpload(B, pb.id, { fileName: "secret.csv", size: csv.length, name: "secret", options, consent: consent(csv.length, "secret.csv") });
    const g = (await import("./storage")).verifyPartToken(new URL((await svc.grantPart(B, plan.uploadId, 1, "http://localhost")).url).searchParams.get("t")!)!;
    await fsStorage(process.env.ARTHUR_FS_STORAGE!).writePart(g.multipartId, g.part, csv);
    await svc.completeUpload(B, plan.uploadId);
    // A queues an ingest job in A's project whose payload names B's upload.
    const { asUser } = await import("./db");
    await asUser(A, (tx) => tx`INSERT INTO public.sources (id, project_id, file_name, size, object_key, status) VALUES ('src_forged', ${pid}, 'x.csv', 1, 'x', 'uploading')`);
    await asUser(A, (tx) => tx`INSERT INTO public.jobs (id, project_id, kind, payload) VALUES ('job_forged', ${pid}, 'ingest', ${tx.json({ uploadId: plan.uploadId, sourceId: "src_forged" })})`);
    expect(await runIngest("job_forged")).toBe(true);
    const [job] = await asService((tx) => tx<{ status: string }[]>`SELECT status FROM public.jobs WHERE id = 'job_forged'`);
    expect(job!.status).toBe("failed");
    const { project } = await svc.getProject(A, pid);
    expect(project.sources.some((s) => s.id === "src_forged")).toBe(false);
    await asService((tx) => tx`DELETE FROM public.sources WHERE id = 'src_forged'`);
    await svc.deleteProject(B, pb.id);
  });

  it("rejects project ids that aren't Arthur's shape", async () => {
    await expect(svc.createProject(A, { ...emptyProject("Bad", "server"), id: "prj_../../etc" })).rejects.toMatchObject({ status: 400 });
  });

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

  /** A server project with one ingested source, for user `who`. */
  async function ingested(who: string, name: string) {
    const p = emptyProject(name, "server");
    await svc.createProject(who, p);
    const plan = await svc.startUpload(who, p.id, { fileName: "survey.csv", size: csv.length, name: "survey", options, consent: consent(csv.length) });
    const g = (await import("./storage")).verifyPartToken(new URL((await svc.grantPart(who, plan.uploadId, 1, "http://localhost")).url).searchParams.get("t")!)!;
    await fsStorage(process.env.ARTHUR_FS_STORAGE!).writePart(g.multipartId, g.part, csv, g.size);
    const { jobId } = await svc.completeUpload(who, plan.uploadId);
    await runIngest(jobId);
    const { project } = await svc.getProject(who, p.id);
    return { pid: p.id, jobId, sourceId: plan.sourceId, table: project.sources.find((x) => x.id === plan.sourceId)?.table ?? "" };
  }

  it("admits queries atomically: concurrent requests can't share the last of today's query time", async () => {
    const { pid: q, table } = await ingested(A, "Admission");
    await asService((tx) => tx`UPDATE public.accounts SET query_ms_today = 0, usage_day = current_date WHERE owner = ${A}`);
    // Room for one reservation of the 90 s deadline, not two.
    process.env.ARTHUR_QUERY_MS_PER_DAY = String(100_000);
    try {
      const both = await Promise.allSettled([runProjectQuery(A, q, `SELECT count(*) FROM ${table}`), runProjectQuery(A, q, `SELECT count(*) FROM ${table}`)]);
      expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(both.find((r) => r.status === "rejected")).toMatchObject({ reason: { status: 429 } });
      // The winner is charged what it used, not the reservation, so the next query fits.
      const [a] = await asService((tx) => tx<{ ms: string }[]>`SELECT query_ms_today AS ms FROM public.accounts WHERE owner = ${A}`);
      expect(Number(a!.ms)).toBeLessThan(20_000);
      await expect(runProjectQuery(A, q, `SELECT count(*) FROM ${table}`)).resolves.toBeTruthy();
    } finally {
      delete process.env.ARTHUR_QUERY_MS_PER_DAY;
    }
  });

  it("caps concurrent queries per user on a worker", async () => {
    const { pid: q, table } = await ingested(A, "Slots");
    const { QUERY_SLOTS } = await import("./worker");
    const all = await Promise.allSettled(Array.from({ length: QUERY_SLOTS.perUser + 1 }, () => runProjectQuery(A, q, `SELECT count(*) FROM ${table}`)));
    expect(all.filter((r) => r.status === "rejected" && (r.reason as { status: number }).status === 429).length).toBeGreaterThanOrEqual(1);
  });

  it("exports a server table as CSV and Parquet through the sandbox, behind an expiring link", async () => {
    const { exportProjectQuery } = await import("./worker");
    const { verifyDownloadToken } = await import("./storage");
    const { pid: q, table } = await ingested(A, "Export");
    const sql = `SELECT major, score FROM ${table} ORDER BY __rid`;
    const csvOut = await exportProjectQuery(A, q, sql, "csv", "http://localhost", "survey.csv");
    expect(csvOut.rowCount).toBe(300);
    const grant = verifyDownloadToken(new URL(csvOut.url).searchParams.get("d")!)!;
    expect(grant.key.startsWith(keys.project(A, q))).toBe(true);
    const { readFileSync } = await import("node:fs");
    const text = readFileSync(fsStorage(process.env.ARTHUR_FS_STORAGE!).pathFor(grant.key), "utf8").split("\n");
    expect(text[0]).toBe("major,score");
    expect(text[1]).toBe("Math,50");
    const pq = await exportProjectQuery(A, q, sql, "parquet", "http://localhost", "survey.parquet");
    const pqKey = verifyDownloadToken(new URL(pq.url).searchParams.get("d")!)!.key;
    expect(readFileSync(fsStorage(process.env.ARTHUR_FS_STORAGE!).pathFor(pqKey)).subarray(0, 4).toString()).toBe("PAR1");
    // Another user can't export from this project, and a guarded query can't read files.
    await expect(exportProjectQuery(B, q, sql, "csv", "http://localhost", "x.csv")).rejects.toMatchObject({ status: 404 });
    await expect(exportProjectQuery(A, q, "SELECT * FROM read_csv('/etc/passwd')", "csv", "http://localhost", "x.csv")).rejects.toMatchObject({ status: 400 });
    // A tampered link is refused.
    expect(verifyDownloadToken(new URL(csvOut.url).searchParams.get("d")!.replace(/\.[^.]+$/, ".AAAA"))).toBeNull();
  });

  it("a purge aborts multipart uploads storage holds under the project, even ones Arthur never recorded", async () => {
    const p = emptyProject("Creation race", "server");
    await svc.createProject(A, p);
    const st = fsStorage(process.env.ARTHUR_FS_STORAGE!);
    // As if storage created the upload but the id never reached the database.
    const mid = await st.createMultipart(`${keys.project(A, p.id)}src_x/r1/original`);
    const { existsSync } = await import("node:fs");
    const dir = path.join(process.env.ARTHUR_FS_STORAGE!, "multipart", mid);
    expect(existsSync(dir)).toBe(true);
    await svc.deleteProject(A, p.id);
    await runPurges({ settleMs: 0, everyMs: 0 });
    expect(existsSync(dir)).toBe(false);
  });

  it("completing an upload is safe to retry after a crash between storage and the job record", async () => {
    const p = emptyProject("Retry complete", "server");
    await svc.createProject(A, p);
    const plan = await svc.startUpload(A, p.id, { fileName: "survey.csv", size: csv.length, name: "survey", options, consent: consent(csv.length) });
    const g = (await import("./storage")).verifyPartToken(new URL((await svc.grantPart(A, plan.uploadId, 1, "http://localhost")).url).searchParams.get("t")!)!;
    const st = fsStorage(process.env.ARTHUR_FS_STORAGE!);
    await st.writePart(g.multipartId, 1, csv, g.size);
    // The first attempt completed the object in storage, then crashed before recording the job.
    const [u] = await asService((tx) => tx<{ object_key: string }[]>`SELECT object_key FROM public.uploads WHERE id = ${plan.uploadId}`);
    await st.completeMultipart(u!.object_key, g.multipartId, await st.listParts(u!.object_key, g.multipartId));
    const { jobId } = await svc.completeUpload(A, plan.uploadId);
    expect(await runIngest(jobId)).toBe(true);
    expect((await svc.getJob(A, jobId)).status).toBe("done");
    await svc.deleteProject(A, p.id);
  });

  it("a query on a project deleted while it runs returns no rows", async () => {
    const { pid: q, table } = await ingested(A, "Deleted mid-query");
    const { testHooks } = await import("./worker");
    let ran = false;
    // Barrier: the delete lands after the sandbox has produced rows and before they are returned.
    testHooks.afterSandbox = async () => {
      ran = true;
      await svc.deleteProject(A, q);
    };
    try {
      await expect(runProjectQuery(A, q, `SELECT count(*) FROM ${table}`)).rejects.toMatchObject({ status: 404 });
      expect(ran).toBe(true);
    } finally {
      delete testHooks.afterSandbox;
    }
  });

  it("refuses to store a processed copy that doesn't fit the quota, and keeps nothing", async () => {
    const C = "user_flow_c";
    await asService(async (tx) => {
      await tx`DELETE FROM public.projects WHERE owner = ${C}`;
      await tx`DELETE FROM public.accounts WHERE owner = ${C}`;
    });
    // The start reservation (2 × size) fits; the real derived database (a DuckDB file is far larger than this small CSV) doesn't.
    process.env.ARTHUR_QUOTA_BYTES = String(csv.length * 2);
    try {
      const r = await ingested(C, "Too big once processed");
      const job = await svc.getJob(C, r.jobId);
      expect(job.status).toBe("failed");
      expect(job.error).toMatch(/doesn.t fit/);
      const { readdirSync } = await import("node:fs");
      const stored = readdirSync(path.join(process.env.ARTHUR_FS_STORAGE!, "objects", keys.project(C, r.pid)), { recursive: true }).map(String);
      expect(stored.filter((f) => f.endsWith("source.duckdb"))).toEqual([]);
    } finally {
      process.env.ARTHUR_QUOTA_BYTES = String(20 * 1024 * 1024);
      await asService((tx) => tx`DELETE FROM public.projects WHERE owner = ${C}`);
    }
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

  it("housekeeping: reaps dead jobs, expires stale uploads and retires unopened projects", async () => {
    const p4 = emptyProject("Old", "server");
    await svc.createProject(A, p4);
    // A job whose third attempt crashed.
    await asService((tx) => tx`INSERT INTO public.jobs (id, owner, project_id, kind, payload, status, attempt, lease_expires_at) VALUES ('job_dead', ${A}, ${p4.id}, 'ingest', '{}', 'running', 3, now() - interval '1 minute')`);
    // An upload left open past its expiry.
    const plan = await svc.startUpload(A, p4.id, { fileName: "stale.csv", size: csv.length, name: "stale", options, consent: consent(csv.length, "stale.csv") });
    await asService((tx) => tx`UPDATE public.uploads SET expires_at = now() - interval '1 minute' WHERE id = ${plan.uploadId}`);
    const before = await asService((tx) => tx<{ b: string }[]>`SELECT bytes_reserved AS b FROM public.accounts WHERE owner = ${A}`);
    const r1 = await runLifecycle();
    expect(r1.reaped).toBeGreaterThanOrEqual(1);
    expect(r1.expired).toBeGreaterThanOrEqual(1);
    const [job] = await asService((tx) => tx<{ status: string }[]>`SELECT status FROM public.jobs WHERE id = 'job_dead'`);
    expect(job!.status).toBe("failed");
    // The unfinished source and its upload record are gone (the upload cascades with its source).
    expect(await asService((tx) => tx`SELECT 1 FROM public.uploads WHERE id = ${plan.uploadId}`)).toHaveLength(0);
    expect(await asService((tx) => tx`SELECT 1 FROM public.sources WHERE id = ${plan.sourceId}`)).toHaveLength(0);
    const after = await asService((tx) => tx<{ b: string }[]>`SELECT bytes_reserved AS b FROM public.accounts WHERE owner = ${A}`);
    // The upload's reservation (original + derived estimate) is released.
    expect(Number(after[0]!.b)).toBe(Number(before[0]!.b) - csv.length * 2);
    // Not opened for longer than its retention period: retired, and its files queued for purge.
    await asService((tx) => tx`UPDATE public.projects SET last_opened_at = now() - make_interval(days => retention_days + 1) WHERE id = ${p4.id}`);
    expect((await runLifecycle()).retired).toBe(1);
    await expect(svc.getProject(A, p4.id)).rejects.toMatchObject({ status: 404 });
    const purges = (await asService((tx) => tx<{ prefix: string; multiparts: { id: string }[] }[]>`SELECT prefix, multiparts FROM public.purges WHERE project_id = ${p4.id} ORDER BY id`));
    // The expired upload's folder (with its multipart, aborted until confirmed), then the whole project.
    expect(purges.map((p) => p.prefix)).toEqual([`${keys.project(A, p4.id)}${plan.sourceId}/`, keys.project(A, p4.id)]);
    expect(purges[0]!.multiparts).toHaveLength(1);
  });

  it("evicts cached copies of sources that no longer exist", async () => {
    const { mkdirSync, writeFileSync } = await import("node:fs");
    mkdirSync(process.env.ARTHUR_CACHE_DIR!, { recursive: true });
    const stale = path.join(process.env.ARTHUR_CACHE_DIR!, "src_gone-x.duckdb");
    writeFileSync(stale, "x");
    expect(await evictStaleCache()).toBeGreaterThanOrEqual(1);
    expect(existsSync(stale)).toBe(false);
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
