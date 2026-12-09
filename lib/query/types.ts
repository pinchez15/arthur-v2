import type { Column, ColumnType } from "@/lib/model/schema";

/** Map a DuckDB type string to Truefield's coarse column type. */
export function toColumnType(raw: string): ColumnType {
  const t = raw.toUpperCase();
  if (t === "VARCHAR" || t.startsWith("VARCHAR") || t === "UUID" || t === "ENUM" || t.startsWith("ENUM")) return "VARCHAR";
  if (["TINYINT", "SMALLINT", "INTEGER", "BIGINT", "HUGEINT", "UTINYINT", "USMALLINT", "UINTEGER", "UBIGINT", "UHUGEINT"].includes(t))
    return "BIGINT";
  // A whole-number DECIMAL(p,0) is an integer: Arrow can't tell it from HUGEINT, so both paths agree.
  if (/^DECIMAL\(\d+,\s*0\)$/.test(t)) return "BIGINT";
  if (t === "DOUBLE" || t === "FLOAT" || t === "REAL" || t.startsWith("DECIMAL")) return "DOUBLE";
  if (t === "BOOLEAN") return "BOOLEAN";
  if (t === "DATE") return "DATE";
  if (t.startsWith("TIMESTAMP")) return "TIMESTAMP";
  if (t === "TIME") return "TIME";
  return "OTHER";
}

export function isNumeric(c: Pick<Column, "type">): boolean {
  return c.type === "BIGINT" || c.type === "DOUBLE";
}

export function isTemporal(c: Pick<Column, "type">): boolean {
  return c.type === "DATE" || c.type === "TIMESTAMP";
}

/** Field role for the field browser (PRD §7.5): dimension, measure or date. */
export function roleOf(c: Pick<Column, "type" | "name">): "measure" | "dimension" | "date" {
  if (isTemporal(c)) return "date";
  if (isNumeric(c) && !/(^|_)(id|code|zip|year)$/i.test(c.name)) return "measure";
  return "dimension";
}

export const TYPE_LABEL: Record<ColumnType, string> = {
  VARCHAR: "text",
  BIGINT: "integer",
  DOUBLE: "decimal",
  BOOLEAN: "true/false",
  DATE: "date",
  TIMESTAMP: "date-time",
  TIME: "time",
  OTHER: "other",
};

/** DuckDB type used when casting to an Truefield column type. */
export const SQL_TYPE: Record<ColumnType, string> = {
  VARCHAR: "VARCHAR",
  BIGINT: "BIGINT",
  DOUBLE: "DOUBLE",
  BOOLEAN: "BOOLEAN",
  DATE: "DATE",
  TIMESTAMP: "TIMESTAMP",
  TIME: "TIME",
  OTHER: "VARCHAR",
};
