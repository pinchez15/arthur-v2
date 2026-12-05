// Column profiling (PRD §7.2): one aggregate query per dataset, computed by the engine.
import type { Column } from "@/lib/model/schema";
import { ident, str } from "@/lib/query/sql";
import { isNumeric, isTemporal } from "@/lib/query/types";
import type { QueryResult } from "@/lib/engine/result";

export interface ColumnProfile {
  name: string;
  type: Column["type"];
  rows: number;
  nulls: number;
  distinct: number;
  min: string | number | null;
  max: string | number | null;
  mean: number | null;
  /** Text columns: values with leading/trailing whitespace. */
  untrimmed: number;
  /** Text columns: values that look numeric. */
  numericLike: number;
  top: { value: string | null; n: number }[];
}

export interface ProfileIssue {
  column: string;
  kind: "nulls" | "whitespace" | "numeric_text" | "constant" | "id_like" | "case_variants" | "duplicates";
  severity: "info" | "warn";
  message: string;
  /** Suggested preparation step kind the UI can offer. */
  fix?: "trim" | "cast" | "fill_null" | "cluster" | "remove" | "dedupe";
}

export function profileSql(datasetSql: string, columns: Column[]): string {
  const parts: string[] = ["count(*) AS __rows"];
  columns.forEach((c, i) => {
    const q = ident(c.name);
    parts.push(`count(*) - count(${q}) AS n${i}`, `approx_count_distinct(${q}) AS d${i}`);
    if (isNumeric(c)) parts.push(`min(${q})::DOUBLE AS lo${i}`, `max(${q})::DOUBLE AS hi${i}`, `avg(${q})::DOUBLE AS m${i}`);
    else if (isTemporal(c)) parts.push(`min(${q})::VARCHAR AS lo${i}`, `max(${q})::VARCHAR AS hi${i}`);
    if (c.type === "VARCHAR") {
      parts.push(`count(*) FILTER (WHERE ${q} <> trim(${q})) AS w${i}`, `count(*) FILTER (WHERE TRY_CAST(replace(replace(trim(${q}), ',', ''), '$', '') AS DOUBLE) IS NOT NULL) AS t${i}`);
    }
  });
  return `SELECT ${parts.join(", ")} FROM (${datasetSql}) __p`;
}

/** Top values for one column (for bars in the profile and value filters). */
export function topValuesSql(datasetSql: string, column: string, limit = 8): string {
  const q = ident(column);
  return `SELECT ${q}::VARCHAR AS v, count(*) AS n FROM (${datasetSql}) __p GROUP BY 1 ORDER BY n DESC, v NULLS LAST LIMIT ${Math.max(1, Math.min(limit, 1000))}`;
}

/** Histogram for a numeric column: 20 equal-width bins. */
export function miniHistSql(datasetSql: string, column: string, bins = 20): string {
  const q = ident(column);
  return `WITH s AS (SELECT ${q}::DOUBLE AS v FROM (${datasetSql}) __p WHERE ${q} IS NOT NULL), b AS (SELECT min(v) lo, max(v) hi FROM s)
SELECT coalesce(least(${bins - 1}, floor((v - lo) / nullif(hi - lo, 0) * ${bins}))::INT, ${Math.floor(bins / 2)}) AS bin, count(*) AS n FROM s, b GROUP BY 1 ORDER BY 1`;
}

export function caseVariantsSql(datasetSql: string, column: string): string {
  const q = ident(column);
  return `SELECT count(*) AS groups FROM (SELECT lower(trim(${q})) k FROM (${datasetSql}) __p WHERE ${q} IS NOT NULL GROUP BY 1 HAVING count(DISTINCT ${q}) > 1)`;
}

export function parseProfile(r: QueryResult, columns: Column[]): { rows: number; columns: ColumnProfile[] } {
  const row = r.rows[0] ?? [];
  const get = (name: string) => {
    const i = r.columns.findIndex((c) => c.name === name);
    return i < 0 ? null : (row[i] ?? null);
  };
  const rows = Number(get("__rows") ?? 0);
  return {
    rows,
    columns: columns.map((c, i) => ({
      name: c.name,
      type: c.type,
      rows,
      nulls: Number(get(`n${i}`) ?? 0),
      distinct: Math.min(Number(get(`d${i}`) ?? 0), rows - Number(get(`n${i}`) ?? 0)),
      min: (get(`lo${i}`) as string | number | null) ?? null,
      max: (get(`hi${i}`) as string | number | null) ?? null,
      mean: get(`m${i}`) == null ? null : Number(get(`m${i}`)),
      untrimmed: Number(get(`w${i}`) ?? 0),
      numericLike: Number(get(`t${i}`) ?? 0),
      top: [],
    })),
  };
}

const pct = (a: number, b: number) => (b === 0 ? "0%" : `${Math.round((a / b) * 1000) / 10}%`);

/** Plain-language data-quality notes. Factual observations only; never conclusions about the data's meaning. */
export function issuesFor(p: ColumnProfile): ProfileIssue[] {
  const out: ProfileIssue[] = [];
  const nonNull = p.rows - p.nulls;
  if (p.nulls > 0)
    out.push({
      column: p.name,
      kind: "nulls",
      severity: p.nulls / Math.max(p.rows, 1) > 0.2 ? "warn" : "info",
      message: `${p.nulls.toLocaleString()} blank ${p.nulls === 1 ? "value" : "values"} (${pct(p.nulls, p.rows)}). Charts leave blanks out of averages and sums; counts of rows include them.`,
      fix: "fill_null",
    });
  if (p.untrimmed > 0)
    out.push({ column: p.name, kind: "whitespace", severity: "warn", message: `${p.untrimmed.toLocaleString()} values have extra spaces at the start or end, so “Math” and “Math ” would count as different groups.`, fix: "trim" });
  if (p.type === "VARCHAR" && nonNull > 0 && p.numericLike / nonNull >= 0.9)
    out.push({
      column: p.name,
      kind: "numeric_text",
      severity: "warn",
      message: `${pct(p.numericLike, nonNull)} of values are numbers stored as text. Convert to a number to average or sum them.`,
      fix: "cast",
    });
  if (nonNull > 1 && p.distinct === 1) out.push({ column: p.name, kind: "constant", severity: "info", message: "Every row has the same value, so this column can't separate groups.", fix: "remove" });
  if (p.rows > 20 && p.distinct >= p.rows * 0.98 && p.type !== "DOUBLE")
    out.push({ column: p.name, kind: "id_like", severity: "info", message: "Almost every value is unique. This looks like an identifier: count it, don't sum or average it." });
  return out;
}

/**
 * Every column's distribution in one round trip: top values for categories, 20-bin histograms for numbers.
 * Rows: (col index, label, n). For numbers the label is the bin index as text.
 */
export function distributionsSql(datasetSql: string, columns: Column[], top = 5): string {
  const parts = columns.map((c, i) => {
    const q = ident(c.name);
    if (isNumeric(c))
      return `SELECT ${i} AS col, bin::VARCHAR AS k, n FROM (SELECT coalesce(least(19, floor((v - lo) / nullif(hi - lo, 0) * 20))::INT, 10) AS bin, count(*) AS n
  FROM (SELECT ${q}::DOUBLE AS v FROM d WHERE ${q} IS NOT NULL) s, (SELECT min(${q})::DOUBLE lo, max(${q})::DOUBLE hi FROM d) b GROUP BY 1)`;
    return `SELECT ${i} AS col, k, n FROM (SELECT ${q}::VARCHAR AS k, count(*) AS n FROM d GROUP BY 1 ORDER BY n DESC, k NULLS LAST LIMIT ${top})`;
  });
  return `WITH d AS MATERIALIZED (${datasetSql}) ${parts.map((p) => `(${p})`).join(" UNION ALL ")}`;
}

export function parseDistributions(rows: (string | number | boolean | null)[][], columns: Column[]) {
  const out = new Map<string, { hist?: number[]; top?: { value: string | null; n: number }[] }>();
  columns.forEach((c) => out.set(c.name, isNumeric(c) ? { hist: Array(20).fill(0) } : { top: [] }));
  for (const [col, k, n] of rows) {
    const c = columns[Number(col)];
    if (!c) continue;
    const e = out.get(c.name)!;
    if (e.hist) {
      if (k !== null) e.hist[Number(k)] = Number(n);
    } else e.top!.push({ value: k === null ? null : String(k), n: Number(n) });
  }
  for (const e of out.values()) e.top?.sort((a, b) => b.n - a.n || String(a.value).localeCompare(String(b.value)));
  return out;
}
