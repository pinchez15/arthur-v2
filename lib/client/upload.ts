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
  const q = new URLSearchParams({ size: String(file.size), name: file.name, key: await fileKey(file) });
  return json(await fetch(`/api/projects/${encodeURIComponent(projectId)}/uploads?${q}`, { cache: "no-store" }));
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

/** Identifies a file's content cheaply: SHA-256 of its first and last MiB, its size and mtime. */
export async function fileKey(file: File): Promise<string> {
  const MiB = 1024 * 1024;
  const head = await file.slice(0, MiB).arrayBuffer();
  const tail = await file.slice(Math.max(0, file.size - MiB)).arrayBuffer();
  const meta = new TextEncoder().encode(`${file.size}:${file.lastModified}`);
  const all = new Uint8Array(head.byteLength + tail.byteLength + meta.byteLength);
  all.set(new Uint8Array(head), 0);
  all.set(new Uint8Array(tail), head.byteLength);
  all.set(meta, head.byteLength + tail.byteLength);
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", all));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}
