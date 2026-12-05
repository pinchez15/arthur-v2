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

/**
 * A value from @duckdb/node-api as a Cell. The one conversion every native path uses (NativeEngine
 * and the sandbox child), so server results can't drift from each other: DuckDB value wrappers
 * with a numeric form (decimals, hugeints) become numbers; dates, timestamps and the rest use their
 * SQL text form, which the browser converter reproduces exactly (lib/engine/temporal.ts).
 */
export function nativeCell(v: unknown): Cell {
  if (v === null || v === undefined) return null;
  if (typeof v !== "object") return normalizeValue(v);
  const w = v as { toString(): string; toDouble?: () => number; scale?: number; value?: unknown };
  // A whole-number DECIMAL stays exact, as in the browser converter; fractional ones are numbers.
  if (w.scale === 0 && typeof w.value === "bigint") return normalizeValue(w.value);
  return normalizeValue(typeof w.toDouble === "function" ? w.toDouble() : w.toString());
}
