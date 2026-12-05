// Arrow (DuckDB-Wasm) → normalized QueryResult, matching NativeEngine's value formatting exactly.
import type { Table } from "apache-arrow";
import { DataType, Type } from "apache-arrow";
import type { Column } from "@/lib/model/schema";
import { toColumnType } from "@/lib/query/types";
import { normalizeValue, type Cell, type QueryResult } from "./result";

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
    case Type.Timestamp:
      return "TIMESTAMP";
    case Type.Time:
      return "TIME";
    default:
      return String(t);
  }
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

function cell(v: unknown, t: DataType): Cell {
  if (v === null || v === undefined) return null;
  switch (t.typeId) {
    case Type.Date: {
      const d = v instanceof Date ? v : new Date(Number(v));
      return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    }
    case Type.Timestamp: {
      const d = v instanceof Date ? v : new Date(Number(v));
      const base = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
      const ms = d.getUTCMilliseconds();
      return ms ? `${base}.${pad(ms, 3)}` : base;
    }
    case Type.Decimal: {
      const d = t as unknown as { scale: number };
      // Arrow returns decimals as Uint32Array-backed BN; its string form is the unscaled integer.
      const raw = typeof v === "object" && v !== null && "toString" in v ? String(v) : String(v);
      const n = Number(raw) / 10 ** d.scale;
      return n;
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
    for (const v of vec as Iterable<unknown>) rows[r++]![c] = cell(v, f.type);
  });
  return { columns, rows };
}
