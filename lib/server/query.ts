// Server-mode queries and exports run in the request's own function (D31): the route has already
// authenticated the user, and the engine reads only that user's stored files.
import type { QueryResult } from "@/lib/engine/result";
import { exportProjectQuery, runProjectQuery } from "./worker";

export type ProjectQueryResult = QueryResult & { truncated: boolean; ms: number };

export async function queryProject(uid: string, projectId: string, sql: string): Promise<ProjectQueryResult> {
  return runProjectQuery(uid, projectId, sql);
}

/** A query's full result as a CSV or Parquet file in storage, with a short-lived download link. */
export async function exportProject(uid: string, projectId: string, sql: string, format: "csv" | "parquet", origin: string, fileName: string): Promise<{ url: string; rowCount: number }> {
  return exportProjectQuery(uid, projectId, sql, format, origin, fileName);
}
