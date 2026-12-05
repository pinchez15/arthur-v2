// Import SQL shared by the browser and server engines (PRD §7.2). The stored table carries __rid,
// the 0-based file row order, so paging, dedupe and ties are stable and identical on both paths.
import type { ImportOptions } from "@/lib/model/schema";
import { ident, RID, str } from "@/lib/query/sql";
import { SQL_TYPE } from "@/lib/query/types";

export function readerSql(path: string, o: ImportOptions, opts: { sampleOnly?: boolean } = {}): string {
  const p = str(path);
  const types = Object.entries(o.types);
  const typeArg = types.length ? `, types = {${types.map(([k, t]) => `${str(k)}: ${str(SQL_TYPE[t])}`).join(", ")}}` : "";
  switch (o.format) {
    case "csv":
    case "tsv": {
      const delim = o.format === "tsv" ? "\t" : o.delimiter;
      const args = [
        `header = ${o.header ? "true" : "false"}`,
        delim ? `delim = ${str(delim)}` : null,
        o.dateFormat ? `dateformat = ${str(o.dateFormat)}` : null,
        o.nullValues?.length ? `nullstr = [${[...o.nullValues, ""].map(str).join(", ")}]` : null,
        `sample_size = ${opts.sampleOnly ? 2048 : 20480}`,
        "ignore_errors = false",
        "null_padding = true",
        "strict_mode = false",
      ].filter(Boolean);
      return `read_csv(${p}, ${args.join(", ")}${typeArg})`;
    }
    case "parquet":
      return `read_parquet(${p})`;
    case "json":
      return `read_json_auto(${p}, format = 'auto', records = 'auto')`;
    case "xlsx":
      // DuckDB's excel extension (vendored for the browser, pre-installed for the server sandbox).
      return `read_xlsx(${p}, header = ${o.header ? "true" : "false"}${o.sheet ? `, sheet = ${str(o.sheet)}` : ""}, all_varchar = false, ignore_errors = true)`;
  }
}

export function importSql(table: string, path: string, o: ImportOptions, opts: { temp?: boolean } = {}): string {
  return `CREATE OR REPLACE ${opts.temp ? "TEMP " : ""}TABLE ${ident(table)} AS ${importSelect(path, o)}`;
}

/** The rows an import produces, with a stable row id. The server writes this straight to Parquet. */
export function importSelect(path: string, o: ImportOptions): string {
  return `SELECT (row_number() OVER () - 1)::BIGINT AS ${ident(RID)}, * FROM ${readerSql(path, o)}`;
}

export function previewSql(path: string, o: ImportOptions, limit = 100): string {
  return `SELECT * FROM ${readerSql(path, o, { sampleOnly: true })} LIMIT ${limit}`;
}

/** Guess the import format from a file name. */
export function formatOf(fileName: string): ImportOptions["format"] | null {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (ext === "csv" || ext === "txt") return "csv";
  if (ext === "tsv" || ext === "tab") return "tsv";
  if (ext === "parquet" || ext === "pq") return "parquet";
  if (ext === "json" || ext === "jsonl" || ext === "ndjson") return "json";
  if (ext === "xlsx" || ext === "xls") return "xlsx";
  return null;
}

/** Extensions a format needs loaded before reading. */
export function extensionFor(format: ImportOptions["format"]): string | null {
  return format === "parquet" ? "parquet" : format === "json" ? "json" : format === "xlsx" ? "excel" : null;
}
