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
const { runIngest, runProjectQuery } = await import("./worker");
const { fsStorage } = await import("./storage");
const { destinationLabel, limits } = await import("./config");
const { asService, closeDb } = await import("./db");

const A = "user_flow_a";
const B = "user_flow_b";
const csv = Buffer.from(["major,score", ...Array.from({ length: 300 }, (_, i) => `${["Math", "Bio", "Econ"][i % 3]},${50 + (i % 50)}`)].join("\n"));
let pid = "";

beforeAll(async () => {
  await asService(async (tx) => {
    await tx`DELETE FROM public.projects WHERE owner IN (${A}, ${B})`;
    await tx`DELETE FROM public.accounts WHERE owner IN (${A}, ${B})`;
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

  it("deletes the project, its rows and its stored files", async () => {
    const objects = path.join(process.env.ARTHUR_FS_STORAGE!, "objects", "u", A, pid);
    expect(existsSync(objects)).toBe(true);
    await expect(svc.deleteProject(B, pid)).rejects.toMatchObject({ status: 404 });
    await svc.deleteProject(A, pid);
    expect(existsSync(objects)).toBe(false);
    expect((await svc.listProjects(A)).map((s) => s.id)).not.toContain(pid);
  });
});
