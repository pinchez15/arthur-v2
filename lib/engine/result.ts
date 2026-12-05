// Normalized query results: identical shape from DuckDB-Wasm (Arrow) and native DuckDB,
// so the UI and the parity tests compare plain values.
import type { Column } from "@/lib/model/schema";

export type Cell = string | number | boolean | null;
export interface QueryResult {
  columns: Column[];
  rows: Cell[][];
  /** Execution time in the engine, excluding time spent waiting in the queue. */
  ms?: number;
}

export function normalizeValue(v: unknown): Cell {
  if (v === null || v === undefined) return null;
  if (typeof v === "bigint") {
    return v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(v) : v.toString();
  }
  if (typeof v === "number") return Number.isFinite(v) ? v : String(v);
  if (typeof v === "boolean" || typeof v === "string") return v;
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

export function rowsToObjects(r: QueryResult): Record<string, Cell>[] {
  return r.rows.map((row) => Object.fromEntries(r.columns.map((c, i) => [c.name, row[i] ?? null])));
}
