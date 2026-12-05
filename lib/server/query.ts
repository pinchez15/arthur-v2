// Where a server-mode query runs (stack-v2, D9). The web tier authenticates the user and forwards
// the query to the analysis worker, which runs it in its sandbox as that user (RLS still applies
// there). The worker trusts the user id only from callers holding ARTHUR_WORKER_TOKEN.
// Without a worker URL, development and single-box installs run the sandbox in this process; a
// hosted web function (Vercel) refuses to, because it has no OS-level sandbox.
import type { QueryResult } from "@/lib/engine/result";
import { ApiError } from "./service";
import { exportProjectQuery, runProjectQuery } from "./worker";

export type ProjectQueryResult = QueryResult & { truncated: boolean; ms: number };

export async function queryProject(uid: string, projectId: string, sql: string): Promise<ProjectQueryResult> {
  const url = process.env.ARTHUR_WORKER_URL;
  if (url) return callWorker<ProjectQueryResult>(url, "/query", { uid, projectId, sql });
  if (process.env.VERCEL) throw new ApiError(503, "Server queries need the analysis worker, which isn't configured. Local projects still work.");
  return runProjectQuery(uid, projectId, sql);
}

/** A query's full result as a CSV or Parquet file in storage, with a short-lived download link. */
export async function exportProject(uid: string, projectId: string, sql: string, format: "csv" | "parquet", origin: string, fileName: string): Promise<{ url: string; rowCount: number }> {
  const url = process.env.ARTHUR_WORKER_URL;
  if (url) return callWorker(url, "/export", { uid, projectId, sql, format, origin, fileName });
  if (process.env.VERCEL) throw new ApiError(503, "Server exports need the analysis worker, which isn't configured.");
  return exportProjectQuery(uid, projectId, sql, format, origin, fileName);
}

export async function callWorker<T>(base: string, path: string, payload: unknown): Promise<T> {
  const token = process.env.ARTHUR_WORKER_TOKEN;
  if (!token) throw new ApiError(503, "The analysis worker isn't configured.");
  let res: Response;
  try {
    res = await fetch(new URL(path, base), {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(110_000),
    });
  } catch {
    throw new ApiError(503, "Arthur's analysis worker didn't respond. Try again in a moment.");
  }
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new ApiError(res.status === 404 && !body?.error ? 503 : res.status, body?.error ?? "The analysis worker refused the request.");
  return body as T;
}
