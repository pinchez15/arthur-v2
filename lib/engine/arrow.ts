// Arrow (DuckDB-Wasm) → normalized QueryResult, matching NativeEngine's value formatting exactly.
import type { Table } from "apache-arrow";
import { DataType, Type } from "apache-arrow";
import type { Column } from "@/lib/model/schema";
import { toColumnType } from "@/lib/query/types";
import { normalizeValue, type Cell, type QueryResult } from "./result";
import { civilFromDays, formatTimestamp } from "./temporal";

function duckTypeOf(t: DataType): string {
  switch (t.typeId) {
    case Type.Utf8:
    case Type.LargeUtf8:
      return "VARCHAR";
    case Type.Bool:
      return "BOOLEAN";
    case Type.Int: {
      const i = t as unknown as { bitWidth: number; isSigned: boolean };
      const s = { 8: "TINYINT", 16: "SMALLINT", 32: "INTEGER", 64: "BIGINT" }[i.bitWidth] ?? "BIGINT";
      return i.isSigned ? s : `U${s}`;
    }
    case Type.Float:
      return (t as unknown as { precision: number }).precision === 1 ? "FLOAT" : "DOUBLE";
    case Type.Decimal: {
      const d = t as unknown as { precision: number; scale: number };
      // DuckDB HUGEINT (e.g. SUM of integers) arrives as DECIMAL(38,0).
      if (d.scale === 0 && d.precision === 38) return "HUGEINT";
      return `DECIMAL(${d.precision},${d.scale})`;
    }
    case Type.Date:
      return "DATE";
    case Type.Timestamp: {
      const ts = t as unknown as { unit: number; timezone?: string | null };
      if (ts.timezone) return "TIMESTAMP WITH TIME ZONE";
      return ["TIMESTAMP_S", "TIMESTAMP_MS", "TIMESTAMP", "TIMESTAMP_NS"][ts.unit] ?? "TIMESTAMP";
    }
    case Type.Time:
      return "TIME";
    default:
      return String(t);
  }
}

function cell(v: unknown, t: DataType): Cell {
  if (v === null || v === undefined) return null;
  switch (t.typeId) {
    case Type.Date: {
      // DateDay and DateMillisecond both arrive as whole days.
      const ms = v instanceof Date ? v.getTime() : Number(v);
      return civilFromDays(Math.floor(ms / 86_400_000));
    }
    case Type.Decimal: {
      const d = t as unknown as { scale: number };
      // Arrow returns decimals as Uint32Array-backed BN; its string form is the unscaled integer.
      const raw = String(v);
      // Whole numbers (HUGEINT sums, DECIMAL(p,0)) stay exact: a number when safe, else the digits,
      // exactly as the native engine does (normalizeValue on a bigint).
      if (d.scale === 0 && /^-?\d+$/.test(raw)) return normalizeValue(BigInt(raw));
      return Number(raw) / 10 ** d.scale;
    }
    default:
      return normalizeValue(v);
  }
}

export function arrowToResult(table: Table): QueryResult {
  const fields = table.schema.fields;
  const columns: Column[] = fields.map((f) => {
    const rawType = duckTypeOf(f.type);
    return { name: f.name, type: toColumnType(rawType), rawType };
  });
  // Column-wise: one visitor lookup per chunk via the iterator, not one per cell via get().
  const n = table.numRows;
  const rows: Cell[][] = Array.from({ length: n }, () => new Array<Cell>(fields.length));
  fields.forEach((f, c) => {
    const vec = table.getChildAt(c)!;
    let r = 0;
    if (f.type.typeId === Type.Timestamp) {
      // Read the raw int64s: the iterator would round to milliseconds.
      const ts = f.type as unknown as { unit: 0 | 1 | 2 | 3; timezone?: string | null };
      for (const data of vec.data) {
        const values = data.values as unknown as BigInt64Array | Int32Array;
        for (let i = 0; i < data.length; i++) {
          if (!data.getValid(i)) {
            rows[r++]![c] = null;
            continue;
          }
          const raw = values instanceof BigInt64Array ? values[i]! : BigInt.asIntN(64, (BigInt(values[2 * i + 1]!) << 32n) | BigInt(values[2 * i]! >>> 0));
          rows[r++]![c] = formatTimestamp(raw, ts.unit, !!ts.timezone);
        }
      }
      return;
    }
    for (const v of vec as Iterable<unknown>) rows[r++]![c] = cell(v, f.type);
  });
  return { columns, rows };
}
