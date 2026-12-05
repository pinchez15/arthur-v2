// The engine the UI talks to. Local mode: DuckDB-Wasm in the browser. Server mode: the sandboxed
// worker behind the API. Both run the same compiled SQL (decision D10, parity tests).
import type { Column, ImportOptions } from "@/lib/model/schema";
import type { QueryResult } from "./result";

export interface Engine {
  mode: "local" | "server";
  /** `signal` drops the query if it is still waiting in the queue when aborted. */
  query(sql: string, opts?: { signal?: AbortSignal }): Promise<QueryResult>;
  queryUntrusted(sql: string, opts?: { signal?: AbortSignal }): Promise<QueryResult>;
  describe(sql: string): Promise<Column[]>;
  /** Local only: a 100-row preview straight from the picked file, before anything is stored. */
  preview?(file: File, o: ImportOptions): Promise<QueryResult>;
  importFile?(file: File, table: string, o: ImportOptions, opts?: { temp?: boolean }): Promise<{ columns: Column[]; rowCount: number }>;
  /** Replace `table` with `staging` in one step (used by relink once the new file checks out). */
  replaceTable?(staging: string, table: string): Promise<void>;
  dropTable?(table: string): Promise<void>;
  hasTable?(table: string): Promise<boolean>;
  persistent?: boolean;
}
