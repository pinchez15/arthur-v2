"use client";
// Server-mode client. The browser sends compiled SQL; the server treats every statement as
// untrusted and runs it in the sandbox against only this project's sources (decision D9).
import type { Engine } from "@/lib/engine/engine";
import type { QueryResult } from "@/lib/engine/result";
import type { Project } from "@/lib/model/schema";

const versions = new Map<string, number>();

async function json<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status})`);
  return body as T;
}

export async function loadServerProject(id: string): Promise<{ project: Project; version: number } | null> {
  const res = await fetch(`/api/projects/${encodeURIComponent(id)}`, { cache: "no-store" });
  if (res.status === 404 || res.status === 401) return null;
  const r = await json<{ project: Project; version: number }>(res);
  versions.set(id, r.version);
  return r;
}

export async function saveServerProject(p: Project): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(p.id)}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ manifest: p, version: versions.get(p.id) ?? 1 }),
  });
  if (res.status === 409) throw new Error("Save conflict: this project changed in another tab. Reload to get the latest version.");
  const r = await json<{ version: number }>(res);
  versions.set(p.id, r.version);
}

export function serverEngine(projectId: string): Engine {
  const run = async (sql: string, opts?: { signal?: AbortSignal }): Promise<QueryResult> => {
    if (typeof navigator !== "undefined" && !navigator.onLine) throw new Error("This is a server project and you're offline. Reconnect to keep working.");
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/query`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sql }),
      signal: opts?.signal,
    });
    return json<QueryResult>(res);
  };
  return {
    mode: "server",
    query: run,
    queryUntrusted: run,
    describe: async (sql) => (await run(`SELECT * FROM (${sql}) LIMIT 0`)).columns,
  };
}
