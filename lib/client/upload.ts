"use client";
// Resumable multipart upload for server mode. Parts go to server-issued grants (presigned URLs
// in production, the dev storage adapter locally). Storage is the record of progress: after a
// reload, starting the same file again resumes from the parts storage reports.
import type { ImportOptions } from "@/lib/model/schema";

export interface UploadPlan {
  uploadId: string;
  sourceId: string;
  partSize: number;
  partsTotal: number;
  destination: string;
  retentionDays: number;
  /** Parts the store already holds (a resumed upload). */
  partsDone?: number[];
}

export interface Consent {
  destination: string;
  size: number;
  retentionDays: number;
  fileName: string;
  acceptedAt: number;
}

async function json<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status})`);
  return body as T;
}

export async function planUpload(projectId: string, file: File): Promise<{ destination: string; retentionDays: number; maxBytes: number; quotaLeft: number; resuming: boolean }> {
  // Only the size goes out before consent; whether this continues an open upload is decided here.
  const plan = await json<{ destination: string; retentionDays: number; maxBytes: number; quotaLeft: number; open: { name: string; size: number; key: string }[] }>(
    await fetch(`/api/projects/${encodeURIComponent(projectId)}/uploads?size=${file.size}`, { cache: "no-store" }),
  );
  const candidates = plan.open.filter((o) => o.name === file.name && o.size === file.size);
  const key = candidates.length ? await fileKey(file) : null;
  return { ...plan, resuming: !!key && candidates.some((o) => o.key === key) };
}

export async function startUpload(projectId: string, file: File, consent: Consent, options: ImportOptions, name: string): Promise<UploadPlan> {
  return json(
    await fetch(`/api/projects/${encodeURIComponent(projectId)}/uploads`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fileName: file.name, size: file.size, consent, options, name, fileKey: await fileKey(file) }),
    }),
  );
}

export async function sendParts(plan: UploadPlan, file: File, onProgress: (sent: number) => void, signal?: AbortSignal): Promise<void> {
  // Only storage's list (checked for exact part lengths on the server) counts as done; a local
  // marker could claim a part storage never kept.
  const done = new Set<number>(plan.partsDone ?? []);
  let sent = [...done].reduce((a, n) => a + Math.min(plan.partSize, file.size - (n - 1) * plan.partSize), 0);
  onProgress(sent);
  const queue = Array.from({ length: plan.partsTotal }, (_, i) => i + 1).filter((n) => !done.has(n));
  const worker = async () => {
    for (let n = queue.shift(); n !== undefined; n = queue.shift()) {
      const start = (n - 1) * plan.partSize;
      const blob = file.slice(start, Math.min(start + plan.partSize, file.size));
      const grant = await json<{ url: string; headers?: Record<string, string> }>(await fetch(`/api/uploads/${plan.uploadId}/parts/${n}`, { method: "POST", signal }));
      for (let attempt = 0; ; attempt++) {
        const res = await fetch(grant.url, { method: "PUT", body: blob, headers: grant.headers, signal }).catch((e: unknown) => {
          if (signal?.aborted) throw e;
          return null;
        });
        if (res?.ok) break;
        // Storage refusing the size is not a connection problem; retrying won't help.
        if (res?.status === 413) throw new Error("Storage refused this file because it is larger than it accepts. Nothing more was sent; delete the upload or use a local project.");
        if (attempt >= 3) throw new Error(`Part ${n} failed to upload. Check your connection and resume.`);
        await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
      }
      done.add(n);
      sent += blob.size;
      onProgress(sent);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
}

export async function completeUpload(uploadId: string): Promise<{ jobId: string }> {
  return json<{ jobId: string }>(await fetch(`/api/uploads/${uploadId}/complete`, { method: "POST" }));
}

export async function abortUpload(uploadId: string): Promise<void> {
  await fetch(`/api/uploads/${uploadId}`, { method: "DELETE" });
}

export interface JobStatus {
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  error?: string;
  result?: { columns: { name: string; type: string }[]; rowCount: number };
}

export async function waitForJob(jobId: string, onTick?: (s: JobStatus) => void, signal?: AbortSignal): Promise<JobStatus> {
  for (let delay = 400; ; delay = Math.min(delay * 1.5, 3000)) {
    const s = await json<JobStatus>(await fetch(`/api/jobs/${jobId}`, { cache: "no-store", signal }));
    onTick?.(s);
    if (s.status === "done" || s.status === "failed" || s.status === "cancelled") return s;
    await new Promise((r) => setTimeout(r, delay));
  }
}

/**
 * The file's content identity, read in full: SHA-256 over each 8 MiB chunk's SHA-256, plus the
 * size ("c:" prefix). Every byte counts, so two files that differ anywhere get different keys,
 * and no chunk larger than 8 MiB is ever held in memory. Cached per File object.
 */
export async function fileKey(file: File): Promise<string> {
  const hit = keys.get(file);
  if (hit) return hit;
  const run = (async () => {
    const CHUNK = 8 * 1024 * 1024;
    const n = Math.max(1, Math.ceil(file.size / CHUNK));
    const digests = new Uint8Array(n * 32 + 8);
    for (let i = 0; i < n; i++) {
      const d = await crypto.subtle.digest("SHA-256", await file.slice(i * CHUNK, (i + 1) * CHUNK).arrayBuffer());
      digests.set(new Uint8Array(d), i * 32);
    }
    new DataView(digests.buffer).setBigUint64(n * 32, BigInt(file.size));
    const d = new Uint8Array(await crypto.subtle.digest("SHA-256", digests));
    return `c:${Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("")}`;
  })();
  keys.set(file, run);
  return run;
}
const keys = new WeakMap<File, Promise<string>>();
