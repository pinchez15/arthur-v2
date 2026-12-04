// SQL text helpers. Every identifier and literal that reaches DuckDB goes through these.

export function ident(name: string): string {
  if (name.length === 0 || name.length > 255) throw new Error("Invalid column name");
  if (name.includes("\u0000")) throw new Error("Invalid column name");
  return `"${name.replaceAll('"', '""')}"`;
}

export function str(value: string): string {
  if (value.includes("\u0000")) throw new Error("Invalid text value");
  return `'${value.replaceAll("'", "''")}'`;
}

export function num(value: number): string {
  if (!Number.isFinite(value)) throw new Error("Invalid number");
  return String(value);
}

export function lit(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return num(value);
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return str(value);
}

/** Internal row-order column carried through every pipeline for stable ordering, dedupe and paging. */
export const RID = "__rid";
