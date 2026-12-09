// Server-mode operations, one function per API action. Every user-facing function takes the
// caller's id and runs through asUser, so Postgres RLS scopes every row it touches (PRD §7.1).
// Route handlers stay thin: auth, parse, call, map errors.
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { ImportOptions, Project, type Source } from "@/lib/model/schema";
import { summarize, type ProjectSummary } from "@/lib/model/summary";
import { asUser } from "./db";
import { destinationLabel, limits } from "./config";
import { keys, storage } from "./storage";

// No parameter properties: the worker runs this file under Node's strip-only TypeScript.
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const id = (prefix: string) => `${prefix}_${randomBytes(9).toString("base64url").replace(/[-_]/g, "x")}`;

// ---------------------------------------------------------------- projects

export async function listProjects(uid: string): Promise<ProjectSummary[]> {
  const rows = await asUser(uid, (tx) => tx<{ manifest: Project }[]>`SELECT manifest FROM public.projects WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT 500`);
  return rows.map((r) => summarize(r.manifest));
}

export const PROJECT_ID = /^prj_[a-z0-9]{6,32}$/;

export async function createProject(uid: string, manifest: unknown): Promise<{ id: string }> {
  const p = Project.parse(manifest);
  // The id becomes part of storage keys: only Truefield's own id shape is accepted.
  if (!PROJECT_ID.test(p.id)) throw new ApiError(400, "Invalid project id.");
  if (p.mode !== "server") throw new ApiError(400, "Only server projects are stored here.");
  if (p.sources.length) throw new ApiError(400, "A new server project starts empty; upload files after creating it.");
  await asUser(uid, (tx) => tx`INSERT INTO public.projects (id, name, manifest, retention_days) VALUES (${p.id}, ${p.name}, ${tx.json(p as never)}, ${limits().retentionDays})`).catch((e: { code?: string }) => {
    if (e.code === "23505") throw new ApiError(409, "A project with this id already exists.");
    throw e;
  });
  return { id: p.id };
}

export async function getProject(uid: string, projectId: string): Promise<{ project: Project; version: number }> {
  const [row] = await asUser(uid, (tx) => tx<{ manifest: Project; version: number }[]>`
    UPDATE public.projects SET last_opened_at = now() WHERE id = ${projectId} AND deleted_at IS NULL RETURNING manifest, version`);
  if (!row) throw new ApiError(404, "Project not found.");
  return { project: Project.parse(row.manifest), version: row.version };
}

/** Optimistic concurrency: the save applies only if nobody saved since `version`. */
export async function saveProject(uid: string, projectId: string, manifest: unknown, version: number): Promise<{ version: number }> {
  const p = Project.parse(manifest);
  if (p.id !== projectId || p.mode !== "server") throw new ApiError(400, "Manifest does not match this project.");
  return asUser(uid, async (tx) => {
    const [cur] = await tx<{ manifest: Project; version: number }[]>`SELECT manifest, version FROM public.projects WHERE id = ${projectId} AND deleted_at IS NULL FOR UPDATE`;
    if (!cur) throw new ApiError(404, "Project not found.");
    if (cur.version !== version) throw new ApiError(409, "This project changed somewhere else. Reload to get the latest version.");
    // Sources are owned by the server (uploads and ingest jobs). Keep the stored list authoritative.
    const merged = { ...p, sources: mergeSources(cur.manifest.sources ?? [], p.sources) };
    const [row] = await tx<{ version: number }[]>`
      UPDATE public.projects SET manifest = ${tx.json(merged as never)}, name = ${p.name}, version = version + 1, updated_at = now()
      WHERE id = ${projectId} RETURNING version`;
    return { version: row!.version };
  });
}

/** Client may rename a source; everything else about it comes from the server copy. */
function mergeSources(server: Source[], client: Source[]): Source[] {
  const names = new Map(client.map((s) => [s.id, s.name]));
  return server.map((s) => ({ ...s, name: names.get(s.id) ?? s.name }));
}

export async function deleteProject(uid: string, projectId: string): Promise<void> {
  const [row] = await asUser(uid, (tx) => tx<{ owner: string }[]>`DELETE FROM public.projects WHERE id = ${projectId} RETURNING owner`);
  if (!row) throw new ApiError(404, "Project not found.");
  // Rows are gone, and the delete trigger queued a durable purge of the files (D18). Remove them
  // now too, so the space comes back at once; if this fails, the worker's sweep finishes the job.
  await storage().removePrefix(keys.project(row.owner, projectId)).catch(() => {});
  await asUser(uid, (tx) => tx`UPDATE public.accounts SET bytes_reserved = public.storage_used(${uid})`);
}

// ---------------------------------------------------------------- uploads

export async function planUpload(uid: string, projectId: string, size: number) {
  const L = limits();
  return asUser(uid, async (tx) => {
    const [p] = await tx`SELECT 1 FROM public.projects WHERE id = ${projectId} AND deleted_at IS NULL`;
    if (!p) throw new ApiError(404, "Project not found.");
    const [a] = await tx<{ bytes_reserved: string }[]>`SELECT bytes_reserved FROM public.accounts`;
    const used = Number(a?.bytes_reserved ?? 0);
    const quotaLeft = Math.max(0, L.quotaBytes - used);
    // This project's own open uploads, so the browser can tell whether the chosen file continues one
    // (its space is already reserved). The match happens in the browser: nothing about the chosen
    // file is sent before the student confirms.
    const open = await tx<{ name: string; size: string; key: string }[]>`
      SELECT file_name AS name, size, file_key AS key FROM public.uploads
      WHERE project_id = ${projectId} AND status = 'open' AND file_key IS NOT NULL AND multipart_id IS NOT NULL AND expires_at > now()`;
    return { destination: destinationLabel(), retentionDays: L.retentionDays, maxBytes: L.maxFileBytes, quotaLeft, open: open.map((o) => ({ ...o, size: Number(o.size) })), fits: size <= L.maxFileBytes && size * 2 <= quotaLeft };
  });
}

/** The byte length part `n` of an upload must have. */
export const expectedPartSize = (n: number, partSize: number, size: number, partsTotal: number) => (n < partsTotal ? partSize : size - partSize * (partsTotal - 1));

const StartBody = z.object({
  fileName: z.string().min(1).max(255),
  size: z.number().int().positive(),
  name: z.string().min(1).max(120),
  options: ImportOptions,
  consent: z.object({ destination: z.string(), size: z.number(), retentionDays: z.number(), fileName: z.string(), acceptedAt: z.number() }),
  /** Client-computed key for the file's content (hash of its first and last MiB, size, mtime). */
  fileKey: z.string().max(200).optional(),
});

const MiB = 1024 * 1024;
/** At least the configured size, and large enough that any allowed file fits in 9,000 parts (S3 allows 10,000). */
export const partSizeFor = (size: number, configured: number) => Math.max(configured, Math.ceil(size / 9_000 / MiB) * MiB);

export async function startUpload(uid: string, projectId: string, body: unknown) {
  const b = StartBody.parse(body);
  const L = limits();
  // Consent must describe exactly this transfer, and be fresh (PRD §7.2: no silent uploads).
  if (b.consent.size !== b.size || b.consent.fileName !== b.fileName || b.consent.destination !== destinationLabel() || b.consent.retentionDays !== L.retentionDays)
    throw new ApiError(400, "The confirmation doesn't match this upload. Review the details and confirm again.");
  if (Math.abs(Date.now() - b.consent.acceptedAt) > 15 * 60_000) throw new ApiError(400, "The confirmation expired. Review the details and confirm again.");
  if (b.size > L.maxFileBytes) throw new ApiError(413, `Files up to ${fmtBytes(L.maxFileBytes)} can be processed on the server.`);
  const partSize = partSizeFor(b.size, L.partSize);
  const partsTotal = Math.ceil(b.size / partSize);
  if (partsTotal > 10_000) throw new ApiError(413, "This file has too many parts for one upload.");

  // The same file again (same name, size and content key) continues its pending upload: the
  // student has just confirmed consent again, and the parts already stored aren't sent twice.
  const fk = b.fileKey;
  if (fk) {
    const [open] = await asUser(uid, async (tx) => tx<{ id: string; source_id: string; object_key: string; multipart_id: string; part_size: number; parts_total: number }[]>`
      SELECT id, source_id, object_key, multipart_id, part_size, parts_total FROM public.uploads
      WHERE project_id = ${projectId} AND status = 'open' AND file_name = ${b.fileName} AND size = ${b.size} AND file_key = ${fk}
        AND multipart_id IS NOT NULL AND expires_at > now()
      ORDER BY created_at DESC LIMIT 1`);
    if (open) {
      await asUser(uid, (tx) => tx`UPDATE public.uploads SET consent = ${tx.json(b.consent)}, dataset_name = ${b.name}, options = ${tx.json(b.options as never)} WHERE id = ${open.id}`);
      // Storage is the authority on what arrived; a part counts only at its exact expected length.
      const stored = (await storage().listParts(open.object_key, open.multipart_id).catch(() => [])).filter((p) => p.part >= 1 && p.part <= open.parts_total && p.size === expectedPartSize(p.part, Number(open.part_size), b.size, open.parts_total));
      return { uploadId: open.id, sourceId: open.source_id, partSize: open.part_size, partsTotal: open.parts_total, destination: destinationLabel(), retentionDays: L.retentionDays, partsDone: stored.map((p) => p.part).sort((a, z) => a - z) };
    }
  }

  const sourceId = id("src");
  const uploadId = id("upl");
  const owner = uid;
  const objectKey = keys.original(owner, projectId, sourceId, 1);
  await asUser(uid, async (tx) => {
    const [p] = await tx`SELECT 1 FROM public.projects WHERE id = ${projectId} AND deleted_at IS NULL`;
    if (!p) throw new ApiError(404, "Project not found.");
    // Reserve quota atomically before any bytes move.
    await tx`INSERT INTO public.accounts (owner) VALUES (${uid}) ON CONFLICT (owner) DO NOTHING`;
    // Reserve the original and an estimate of its derived copy (2 × size), atomically.
    const [r] = await tx`UPDATE public.accounts SET bytes_reserved = bytes_reserved + ${b.size * 2} WHERE bytes_reserved + ${b.size * 2} <= ${L.quotaBytes} RETURNING bytes_reserved`;
    if (!r) throw new ApiError(413, `This upload would go over your ${fmtBytes(L.quotaBytes)} storage limit. Delete a server project to make room.`);
    await tx`INSERT INTO public.sources (id, project_id, file_name, size, object_key, status) VALUES (${sourceId}, ${projectId}, ${b.fileName}, ${b.size}, ${objectKey}, 'uploading')`;
    await tx`INSERT INTO public.uploads (id, project_id, source_id, object_key, size, part_size, parts_total, consent, file_name, dataset_name, options, file_key)
      VALUES (${uploadId}, ${projectId}, ${sourceId}, ${objectKey}, ${b.size}, ${partSize}, ${partsTotal}, ${tx.json(b.consent)}, ${b.fileName}, ${b.name}, ${tx.json(b.options as never)}, ${b.fileKey ?? null})`;
  });
  try {
    const multipartId = await storage().createMultipart(objectKey);
    const [kept] = await asUser(uid, (tx) => tx`UPDATE public.uploads SET multipart_id = ${multipartId} WHERE id = ${uploadId} RETURNING id`);
    // Deleted while storage was creating it: abort now. If that fails, the project's purge finds
    // the upload under its prefix in storage and aborts it.
    if (!kept) {
      await storage().abortMultipart(objectKey, multipartId).catch(() => {});
      throw new ApiError(404, "Project not found.");
    }
  } catch (e) {
    await abortUpload(uid, uploadId);
    throw e;
  }
  return { uploadId, sourceId, partSize, partsTotal, destination: destinationLabel(), retentionDays: L.retentionDays, partsDone: [] as number[] };
}

interface UploadRow {
  id: string;
  project_id: string;
  source_id: string;
  multipart_id: string | null;
  object_key: string;
  size: string;
  part_size: string;
  parts_total: number;
  status: string;
  expires_at: Date;
}

async function openUpload(uid: string, uploadId: string): Promise<UploadRow> {
  const [u] = await asUser(uid, (tx) => tx<UploadRow[]>`SELECT * FROM public.uploads WHERE id = ${uploadId}`);
  if (!u) throw new ApiError(404, "Upload not found.");
  if (u.status !== "open") throw new ApiError(409, `This upload is already ${u.status}.`);
  if (u.expires_at.getTime() < Date.now()) throw new ApiError(410, "This upload expired. Start it again.");
  if (!u.multipart_id) throw new ApiError(409, "This upload isn't ready yet.");
  return u;
}

export async function grantPart(uid: string, uploadId: string, part: number, origin: string) {
  const u = await openUpload(uid, uploadId);
  if (!Number.isInteger(part) || part < 1 || part > u.parts_total) throw new ApiError(400, "Invalid part number.");
  const size = expectedPartSize(part, Number(u.part_size), Number(u.size), u.parts_total);
  return storage().grantPart(u.object_key, u.multipart_id!, part, origin, size);
}

export async function completeUpload(uid: string, uploadId: string): Promise<{ jobId: string }> {
  const u = await openUpload(uid, uploadId);
  // Retry-safe: if a previous call completed the object in storage but crashed before recording
  // the job, the multipart session is gone and the object exists; record the job now.
  const done = await storage().exists(u.object_key);
  if (!done) {
    const parts = await storage().listParts(u.object_key, u.multipart_id!);
    const total = parts.reduce((a, p) => a + p.size, 0);
    if (parts.length !== u.parts_total || total !== Number(u.size)) throw new ApiError(409, `Only ${parts.length} of ${u.parts_total} parts arrived. Resume the upload.`);
    await storage().completeMultipart(u.object_key, u.multipart_id!, parts);
  }
  const jobId = id("job");
  await asUser(uid, async (tx) => {
    await tx`UPDATE public.uploads SET status = 'completed' WHERE id = ${uploadId}`;
    await tx`UPDATE public.sources SET status = 'ingesting', updated_at = now() WHERE id = ${u.source_id}`;
    await tx`INSERT INTO public.jobs (id, project_id, kind, payload) VALUES (${jobId}, ${u.project_id}, 'ingest', ${tx.json({ uploadId, sourceId: u.source_id })})`;
  });
  return { jobId };
}

export async function abortUpload(uid: string, uploadId: string): Promise<void> {
  const [u] = await asUser(uid, (tx) => tx<UploadRow[]>`SELECT * FROM public.uploads WHERE id = ${uploadId}`);
  if (!u) return;
  if (u.multipart_id) await storage().abortMultipart(u.object_key, u.multipart_id);
  await asUser(uid, async (tx) => {
    await tx`DELETE FROM public.sources WHERE id = ${u.source_id} AND status = 'uploading'`;
    await tx`UPDATE public.accounts SET bytes_reserved = public.storage_used(${uid})`;
  });
}

// ---------------------------------------------------------------- jobs

export async function getJob(uid: string, jobId: string) {
  const [j] = await asUser(uid, (tx) => tx<{ status: string; error: string | null; result: unknown }[]>`SELECT status, error, result FROM public.jobs WHERE id = ${jobId}`);
  if (!j) throw new ApiError(404, "Job not found.");
  return { status: j.status, ...(j.error ? { error: j.error } : {}), ...(j.result ? { result: j.result } : {}) };
}

export function fmtBytes(n: number): string {
  const u = ["bytes", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) (n /= 1024), i++;
  return `${i ? n.toFixed(n < 10 ? 1 : 0) : n} ${u[i]}`;
}
