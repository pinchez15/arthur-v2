// Worksheet → (SQL, Vega-Lite spec, labels). PRD §7.5, §8.
// DuckDB computes every number (aggregates, bins, box-plot summaries, samples). Vega-Lite only draws.
import { humaniseLabel } from "./display-name";
import { COLOR } from "@/lib/design/tokens";
import type { Aggregate, CalcField, Column, FieldRef, Worksheet, WorksheetFilter } from "@/lib/model/schema";
import { compileFormula } from "./calc";
import { CompileError } from "./pipeline";
import { ident, lit, num, RID, str } from "./sql";
import { isNumeric, isTemporal } from "./types";

export const MAX_MARKS = 5000;
export const SCATTER_SAMPLE = 5000;
export const TABLE_ROWS = 1000;
export const OUTLIER_CAP = 200;

export interface ChartQuery {
  sql: string;
  /** Vega-Lite spec without data; render with { values: rows } as data "table". */
  spec: Record<string, unknown>;
  labels: ChartLabels;
  /** Output column names in the query result. */
  fields: Record<"x" | "y" | "c" | "x2" | "lo" | "q1" | "med" | "q3" | "hi" | "n", string | undefined>;
}

export interface ChartLabels {
  title: string;
  /** e.g. "Sum of fee by major" — always shown when a measure is summarized (PRD §7.5). */
  aggregation: string | null;
  xTitle: string;
  yTitle: string;
  colorTitle?: string;
  /** Plain-language notes: sampling, caps, filters, top-N. */
  notes: string[];
  /** Total rows behind the chart, filled by a separate count query when needed. */
}

const AGG_LABEL: Record<Aggregate, string> = {
  sum: "Sum of",
  avg: "Average",
  median: "Median",
  min: "Minimum",
  max: "Maximum",
  count: "Count of",
  count_distinct: "Distinct count of",
  none: "",
};

export const aggLabel = (r: FieldRef | undefined, fallback = "rows") =>
  r ? (r.agg === "none" ? r.field : `${AGG_LABEL[r.agg]} ${r.field}`) : `Number of ${fallback}`;

interface Ctx {
  columns: Column[];
  calc: Map<string, { sql: string; aggregate: boolean; type: Column["type"] }>;
}

function resolve(ctx: Ctx, name: string): { sql: string; aggregate: boolean; type: Column["type"] } {
  const col = ctx.columns.find((c) => c.name === name);
  if (col) return { sql: ident(col.name), aggregate: false, type: col.type };
  const calc = ctx.calc.get(name);
  if (calc) return calc;
  throw new CompileError(`Field "${name}" is no longer in this dataset`);
}

/** Axis label for a blank category: "(blank)" rather than Vega's "null". */
const BLANK_LABEL = "datum.value === null ? '(blank)' : datum.label";

function dimExpr(ctx: Ctx, r: FieldRef): string {
  const f = resolve(ctx, r.field);
  if (f.aggregate) throw new CompileError(`"${r.field}" is a summary and can't be used as a category`);
  if (r.timeUnit !== "none" && isTemporal(f)) return `CAST(date_trunc('${r.timeUnit}', ${f.sql}) AS DATE)`;
  return f.sql;
}

/**
 * Rows behind each mark (n) and the rows left out because the measure is blank (nb), so the chart can
 * say both. Only for a summarised plain field; counts of rows have no blanks to leave out.
 */
function groupCounts(ctx: Ctx, r: FieldRef | undefined): string {
  if (!r || r.agg === "none" || r.agg === "count") return "";
  const f = resolve(ctx, r.field);
  if (f.aggregate) return "";
  return `, count(${f.sql}) AS n, count(*) - count(${f.sql}) AS nb`;
}

/** Total blank measure values left out of a chart's summaries (0 if the query doesn't track them). */
export function blanksLeftOut(values: Record<string, unknown>[] | null | undefined): number {
  if (!values) return 0;
  return values.reduce((a, v) => a + (v.kind === "outlier" ? 0 : Number(v.nb ?? 0)), 0);
}

/** The line under a chart title: how values were summarised, and how many blanks that left out. */
export function methodLine(labels: ChartLabels | undefined, values: Record<string, unknown>[] | null | undefined): string | null {
  if (!labels) return null;
  const b = blanksLeftOut(values);
  const parts = [labels.aggregation && labels.aggregation !== labels.title ? labels.aggregation : null, b ? `${b.toLocaleString()} blank ${b === 1 ? "value" : "values"} left out` : null];
  return parts.filter(Boolean).join(" · ") || null;
}

function measureExpr(ctx: Ctx, r: FieldRef | undefined): string {
  if (!r) return "count(*)";
  const f = resolve(ctx, r.field);
  if (f.aggregate) return f.sql;
  switch (r.agg) {
    case "sum":
      return `sum(${f.sql})`;
    case "avg":
      return `avg(${f.sql})`;
    case "median":
      return `median(${f.sql})`;
    case "min":
      return `min(${f.sql})`;
    case "max":
      return `max(${f.sql})`;
    case "count":
      return `count(${f.sql})`;
    case "count_distinct":
      return `count(DISTINCT ${f.sql})`;
    case "none":
      return isNumeric(f) ? `sum(${f.sql})` : `count(${f.sql})`;
  }
}

export function filterSql(ctx: Ctx, f: WorksheetFilter): string {
  const field = resolve(ctx, f.field);
  if (field.aggregate) throw new CompileError("Filters on summary fields are not supported yet");
  const x = field.sql;
  switch (f.kind) {
    case "values": {
      const vals = f.values.filter((v) => v !== null);
      const parts = [];
      if (vals.length) parts.push(`${x} IN (${vals.map((v) => lit(v)).join(", ")})`);
      if (f.values.includes(null)) parts.push(`${x} IS NULL`);
      const inner = parts.length ? `(${parts.join(" OR ")})` : "FALSE";
      return f.exclude ? `NOT coalesce(${inner}, FALSE)` : inner;
    }
    case "range": {
      const parts = [];
      if (f.min !== null) parts.push(`${x} >= ${num(f.min)}`);
      if (f.max !== null) parts.push(`${x} <= ${num(f.max)}`);
      return parts.length ? parts.join(" AND ") : "TRUE";
    }
    case "date_range": {
      const parts = [];
      if (f.from) parts.push(`${x} >= CAST(${str(f.from)} AS DATE)`);
      if (f.to) parts.push(`${x} <= CAST(${str(f.to)} AS DATE)`);
      return parts.length ? parts.join(" AND ") : "TRUE";
    }
    case "top_n": {
      const by = measureExpr(ctx, f.by);
      return `${x} IN (SELECT ${x} FROM base0 GROUP BY ${x} ORDER BY ${by} ${f.direction === "top" ? "DESC" : "ASC"} NULLS LAST, ${x} LIMIT ${f.n})`;
    }
  }
}

export function describeFilter(f: WorksheetFilter): string {
  switch (f.kind) {
    case "values":
      return `${f.field} ${f.exclude ? "is not" : "is"} ${f.values.length <= 3 ? f.values.map((v) => (v === null ? "blank" : String(v))).join(", ") : `one of ${f.values.length} values`}`;
    case "range":
      return `${f.field} ${f.min !== null && f.max !== null ? `between ${f.min} and ${f.max}` : f.min !== null ? `≥ ${f.min}` : `≤ ${f.max}`}`;
    case "date_range":
      return `${f.field} ${f.from && f.to ? `from ${f.from} to ${f.to}` : f.from ? `from ${f.from}` : `until ${f.to}`}`;
    case "top_n":
      return `${f.direction === "top" ? "Top" : "Bottom"} ${f.n} ${f.field} by ${aggLabel(f.by).toLowerCase()}`;
  }
}

export interface ChartInput {
  worksheet: Worksheet;
  datasetSql: string;
  columns: Column[];
  calcFields: CalcField[];
  /** Extra filters, e.g. from a story point or a cross-filter selection. */
  extraFilters?: WorksheetFilter[];
}

export function compileChart(input: ChartInput): ChartQuery {
  const clean = { ...input, worksheet: withCleanTitles(input.worksheet) };
  return humanise(compileChartRaw(clean), clean);
}

/** A typed title of only spaces is no title: the chart falls back to its own, so axes are never blank. */
export function withCleanTitles<W extends { format: { title?: string; subtitle?: string; xTitle?: string; yTitle?: string } }>(w: W): W {
  const t = (s?: string) => (s && s.trim() ? s.trim() : undefined);
  const f = w.format;
  return { ...w, format: { ...f, title: t(f.title), subtitle: t(f.subtitle), xTitle: t(f.xTitle), yTitle: t(f.yTitle) } };
}

/**
 * Chart-facing labels use plain names ("Hours studied", not "hours_studied") in titles, axes, legends
 * and tooltips. Titles the student typed in Format are left exactly as written.
 */
function humanise(q: ChartQuery, input: ChartInput): ChartQuery {
  const f = input.worksheet.format;
  const typed = new Set([f.title, f.xTitle, f.yTitle].filter((x): x is string => !!x));
  const fields = [...input.columns.map((c) => c.name), ...input.calcFields.map((c) => c.name)];
  const h = (s: string) => (typed.has(s) || !s ? s : humaniseLabel(s, fields));
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "title" && typeof x === "string" ? h(x) : walk(x)]));
    return v;
  };
  const l = q.labels;
  return {
    ...q,
    spec: walk(q.spec) as Record<string, unknown>,
    labels: { ...l, title: h(l.title), xTitle: h(l.xTitle), yTitle: h(l.yTitle), colorTitle: l.colorTitle && h(l.colorTitle), aggregation: l.aggregation && humaniseLabel(l.aggregation, fields) },
  };
}

function compileChartRaw(input: ChartInput): ChartQuery {
  const { worksheet: w } = input;
  const ctx: Ctx = { columns: input.columns, calc: new Map() };
  const rowCalcs: string[] = [];
  for (const cf of input.calcFields) {
    const c = compileFormula(cf.expr, input.columns);
    if (c.aggregate) ctx.calc.set(cf.name, { sql: c.sql, aggregate: true, type: c.type });
    else {
      rowCalcs.push(`${c.sql} AS ${ident(cf.name)}`);
      ctx.calc.set(cf.name, { sql: ident(cf.name), aggregate: false, type: c.type });
    }
  }
  const filters = [...w.filters, ...(input.extraFilters ?? [])];
  const plain = filters.filter((f) => f.kind !== "top_n");
  const topn = filters.filter((f) => f.kind === "top_n");
  const base0 = `SELECT *${rowCalcs.length ? ", " + rowCalcs.join(", ") : ""} FROM (${input.datasetSql}) __ds${
    plain.length ? ` WHERE ${plain.map((f) => `coalesce(${filterSql(ctx, f)}, FALSE)`).join(" AND ")}` : ""
  }`;
  const base = `SELECT * FROM base0${topn.length ? ` WHERE ${topn.map((f) => filterSql(ctx, f)).join(" AND ")}` : ""}`;
  const pre = `WITH base0 AS (${base0}), base AS (${base})`;

  const notes = filters.map(describeFilter);
  const nullsHidden = w.format.nulls === "hide";
  const xT = w.format.xTitle;
  const yT = w.format.yTitle;

  const needs = (r: FieldRef | undefined, what: string): FieldRef => {
    if (!r) throw new CompileError(`Add a field to ${what}`);
    return r;
  };

  switch (w.chart) {
    case "bar":
    case "stacked_bar":
    case "line":
    case "area": {
      const xRef = needs(w.x, "Columns (x)");
      const xField = resolve(ctx, xRef.field);
      // Horizontal bars when the category is on rows: x is the measure, y the category.
      const horizontal = (w.chart === "bar" || w.chart === "stacked_bar") && w.y && !resolve(ctx, w.y.field).aggregate && w.y.agg === "none" && (xRef.agg !== "none" || xField.aggregate);
      const dimRef = horizontal ? w.y! : xRef;
      const meaRef = horizontal ? xRef : w.y;
      const dim = dimExpr(ctx, dimRef);
      const mea = measureExpr(ctx, meaRef);
      const color = w.color ? dimExpr(ctx, w.color) : null;
      if (w.chart === "stacked_bar" && !color) throw new CompileError("A stacked bar needs a field on Color to stack by");
      const where = nullsHidden ? ` WHERE ${dim} IS NOT NULL${color ? ` AND ${color} IS NOT NULL` : ""}` : "";
      const order = sortSql(w.format.sort, "x", "y");
      const sql = `${pre} SELECT ${dim} AS x, ${color ? `${color} AS c, ` : ""}${mea} AS y${groupCounts(ctx, meaRef)} FROM base${where} GROUP BY ALL ORDER BY ${order} LIMIT ${MAX_MARKS + 1}`;
      const measureTitle = meaRef ? aggLabel(effectiveAgg(ctx, meaRef)) : "Number of rows";
      const dimTitle = dimRef.timeUnit !== "none" ? `${dimRef.field} (${dimRef.timeUnit})` : dimRef.field;
      const labels: ChartLabels = {
        title: w.format.title ?? `${measureTitle} by ${dimTitle}`,
        aggregation: `${measureTitle} by ${dimTitle}${w.color ? ` and ${w.color.field}` : ""}`,
        xTitle: (horizontal ? yT : xT) ?? dimTitle,
        yTitle: (horizontal ? xT : yT) ?? measureTitle,
        colorTitle: w.color?.field,
        notes,
      };
      const temporal = isTemporal(xField) || dimRef.timeUnit !== "none";
      const mark = w.chart === "line" ? "line" : w.chart === "area" ? "area" : "bar";
      const dimEnc = {
        field: "x",
        type: temporal ? "temporal" : isNumeric(resolve(ctx, dimRef.field)) && mark !== "bar" ? "quantitative" : "ordinal",
        title: labels.xTitle,
        sort: mark === "bar" ? vlSort(w.format.sort) : undefined,
        ...(temporal ? { timeUnit: vlTimeUnit(dimRef.timeUnit) } : { axis: { labelExpr: BLANK_LABEL } }),
      };
      const meaEnc = { field: "y", type: "quantitative", title: labels.yTitle, stack: w.chart === "stacked_bar" || w.chart === "area" ? "zero" : null, axis: { format: d3Format(w.format.numberFormat) } };
      const spec = vlBase(labels, {
        mark: { type: mark, ...(mark === "line" ? { point: true, strokeWidth: 2 } : {}), ...(mark === "area" ? { opacity: 0.85, line: true } : {}), ...(mark === "bar" ? { cornerRadiusEnd: 2 } : {}) },
        encoding: {
          ...(horizontal ? { y: { ...dimEnc, title: labels.xTitle }, x: { ...meaEnc, title: labels.yTitle } } : { x: dimEnc, y: meaEnc }),
          ...(color ? { color: { field: "c", type: "nominal", title: labels.colorTitle } } : {}),
          tooltip: [
            { field: "x", type: dimEnc.type, title: labels.xTitle, ...(temporal ? { timeUnit: vlTimeUnit(dimRef.timeUnit) } : {}) },
            ...(color ? [{ field: "c", type: "nominal", title: labels.colorTitle }] : []),
            { field: "y", type: "quantitative", title: labels.yTitle, format: d3Format(w.format.numberFormat) || "," },
            ...(groupCounts(ctx, meaRef) ? [{ field: "n", type: "quantitative", title: "Rows with a value", format: "," }, { field: "nb", type: "quantitative", title: "Blank, left out", format: "," }] : []),
          ],
        },
      });
      return { sql, spec, labels, fields: f({ x: "x", y: "y", c: color ? "c" : undefined }) };
    }
    case "scatter": {
      const xr = needs(w.x, "Columns (x)");
      const yr = needs(w.y, "Rows (y)");
      const xf = resolve(ctx, xr.field);
      const yf = resolve(ctx, yr.field);
      if (!isNumeric(xf) && !xf.aggregate) throw new CompileError("A scatter plot needs a number on Columns (x)");
      if (!isNumeric(yf) && !yf.aggregate) throw new CompileError("A scatter plot needs a number on Rows (y)");
      const aggregated = xr.agg !== "none" || yr.agg !== "none" || xf.aggregate || yf.aggregate;
      const color = w.color ? dimExpr(ctx, w.color) : null;
      let sql: string;
      if (aggregated) {
        if (!color) throw new CompileError("A summarized scatter plot needs a field on Color to group points by");
        sql = `${pre} SELECT ${color} AS c, ${measureExpr(ctx, xr)} AS x, ${measureExpr(ctx, yr)} AS y FROM base GROUP BY ALL LIMIT ${MAX_MARKS + 1}`;
      } else {
        // Deterministic sample: hash of the row id, so both engines pick the same rows.
        sql = `${pre}, pts AS (SELECT ${xf.sql} AS x, ${yf.sql} AS y${color ? `, ${color} AS c` : ""}, hash(${ident(RID)}) AS h FROM base WHERE ${xf.sql} IS NOT NULL AND ${yf.sql} IS NOT NULL)
SELECT x, y${color ? ", c" : ""}, (SELECT count(*) FROM pts) AS n FROM pts ORDER BY h LIMIT ${SCATTER_SAMPLE}`;
      }
      const labels: ChartLabels = {
        title: w.format.title ?? `${aggLabel(xr)} vs ${aggLabel(yr)}`,
        aggregation: aggregated ? `${aggLabel(effectiveAgg(ctx, xr))} and ${aggLabel(effectiveAgg(ctx, yr))} per ${w.color!.field}` : null,
        xTitle: xT ?? aggLabel(xr),
        yTitle: yT ?? aggLabel(yr),
        colorTitle: w.color?.field,
        notes: [...notes, ...(aggregated ? [] : ["Each point is one row. Rows with a blank x or y are left out."])],
      };
      const spec = vlBase(labels, {
        mark: { type: "point", filled: true, opacity: 0.7, size: 36 },
        encoding: {
          x: { field: "x", type: "quantitative", title: labels.xTitle, scale: { zero: false } },
          y: { field: "y", type: "quantitative", title: labels.yTitle, scale: { zero: false } },
          ...(color ? { color: { field: "c", type: "nominal", title: labels.colorTitle } } : {}),
          tooltip: [{ field: "x", type: "quantitative", title: labels.xTitle, format: "," }, { field: "y", type: "quantitative", title: labels.yTitle, format: "," }, ...(color ? [{ field: "c", title: labels.colorTitle }] : [])],
        },
      });
      return { sql, spec, labels, fields: f({ x: "x", y: "y", c: color ? "c" : undefined, n: aggregated ? undefined : "n" }) };
    }
    case "histogram": {
      const xr = needs(w.x, "Columns (x)");
      const xf = resolve(ctx, xr.field);
      if (!isNumeric(xf) || xf.aggregate) throw new CompileError("A histogram needs a number field on Columns (x)");
      const k = w.format.binCount ?? 0;
      const sql = `${pre}, v AS (SELECT CAST(${xf.sql} AS DOUBLE) AS v FROM base WHERE ${xf.sql} IS NOT NULL),
s AS (SELECT min(v) lo, max(v) hi, count(*) n, quantile_cont(v, 0.25) q1, quantile_cont(v, 0.75) q3 FROM v),
p AS (SELECT lo, hi, n, CASE WHEN ${k} > 0 THEN ${k} ELSE greatest(1, least(60, CAST(ceil(CASE WHEN q3 > q1 THEN (hi - lo) / (2 * (q3 - q1) / pow(n, 1.0/3)) ELSE log2(n) + 1 END) AS BIGINT))) END AS k FROM s),
b AS (SELECT least(CAST(floor((v - lo) / nullif((hi - lo) / k, 0)) AS BIGINT), k - 1) AS i FROM v, p)
SELECT lo + coalesce(i, 0) * coalesce(nullif((hi - lo) / k, 0), 1) AS x, lo + (coalesce(i, 0) + 1) * coalesce(nullif((hi - lo) / k, 0), 1) AS x2, count(*) AS y FROM b, p GROUP BY ALL ORDER BY x`;
      const labels: ChartLabels = {
        title: w.format.title ?? `Distribution of ${xr.field}`,
        aggregation: `Number of rows in each ${xr.field} range`,
        xTitle: xT ?? `${xr.field} (binned)`,
        yTitle: yT ?? "Number of rows",
        notes: [...notes, "Blank values are not counted."],
      };
      const spec = vlBase(labels, {
        mark: { type: "bar", binSpacing: 1 },
        encoding: {
          x: { field: "x", type: "quantitative", title: labels.xTitle, bin: { binned: true } },
          x2: { field: "x2" },
          y: { field: "y", type: "quantitative", title: labels.yTitle },
          tooltip: [{ field: "x", title: "From", format: ",.4~g" }, { field: "x2", title: "To", format: ",.4~g" }, { field: "y", title: "Rows", format: "," }],
        },
      });
      return { sql, spec, labels, fields: f({ x: "x", x2: "x2", y: "y" }) };
    }
    case "boxplot": {
      const yr = needs(w.y, "Rows (y)");
      const yf = resolve(ctx, yr.field);
      if (!isNumeric(yf) || yf.aggregate) throw new CompileError("A box plot needs a number field on Rows (y)");
      const group = w.x ? dimExpr(ctx, w.x) : "'All rows'";
      // A blank group is a real group unless the sheet hides blanks, so every join matches NULL to NULL.
      const keep = w.x && nullsHidden ? ` AND ${group} IS NOT NULL` : "";
      const sql = `${pre}, v AS (SELECT ${group} AS x, CAST(${yf.sql} AS DOUBLE) AS v FROM base WHERE ${yf.sql} IS NOT NULL${keep}),
q AS (SELECT x, quantile_cont(v, 0.25) q1, median(v) med, quantile_cont(v, 0.75) q3, count(*) n FROM v GROUP BY x),
w AS (SELECT q.x, q1, med, q3, n, min(v.v) FILTER (WHERE v.v >= q1 - 1.5 * (q3 - q1)) lo, max(v.v) FILTER (WHERE v.v <= q3 + 1.5 * (q3 - q1)) hi FROM q JOIN v ON v.x IS NOT DISTINCT FROM q.x GROUP BY ALL),
o AS (SELECT v.x, v.v, row_number() OVER (PARTITION BY v.x ORDER BY abs(v.v - w.med) DESC, v.v) r, count(*) OVER (PARTITION BY v.x) nout FROM v JOIN w ON v.x IS NOT DISTINCT FROM w.x WHERE v.v < w.lo OR v.v > w.hi),
b AS (SELECT ${group} AS x, count(*) AS nb FROM base WHERE ${yf.sql} IS NULL${keep} GROUP BY 1)
SELECT 'box' AS kind, w.x, lo, q1, med, q3, hi, n, NULL::DOUBLE AS y, 0 AS nout, coalesce(b.nb, 0) AS nb FROM w LEFT JOIN b ON b.x IS NOT DISTINCT FROM w.x
UNION ALL SELECT 'outlier', x, NULL, NULL, NULL, NULL, NULL, NULL, v, nout, 0 FROM o WHERE r <= ${OUTLIER_CAP}
UNION ALL SELECT 'blanks', x, NULL, NULL, NULL, NULL, NULL, 0, NULL, 0, nb FROM b WHERE NOT EXISTS (SELECT 1 FROM w WHERE w.x IS NOT DISTINCT FROM b.x)
ORDER BY 1, 2 NULLS LAST LIMIT ${MAX_MARKS + 1}`;
      const labels: ChartLabels = {
        title: w.format.title ?? `${yr.field}${w.x ? ` by ${w.x.field}` : ""}`,
        aggregation: `Quartiles of ${yr.field}${w.x ? ` for each ${w.x.field}` : ""}`,
        xTitle: xT ?? w.x?.field ?? "",
        yTitle: yT ?? yr.field,
        notes: [...notes, "Box: middle 50% of values (25th to 75th percentile) with the median line. Whiskers: values within 1.5 × the box height. Dots: values beyond the whiskers."],
      };
      const enc = (extra: Record<string, unknown>) => ({ x: { field: "x", type: "nominal", title: labels.xTitle, axis: w.x ? { labelExpr: BLANK_LABEL } : { labels: false, ticks: false } }, ...extra });
      const spec = vlBase(labels, {
        layer: [
          { transform: [{ filter: "datum.kind === 'box'" }], mark: { type: "rule", color: COLOR.body }, encoding: enc({ y: { field: "lo", type: "quantitative", title: labels.yTitle, scale: { zero: false } }, y2: { field: "hi" } }) },
          {
            transform: [{ filter: "datum.kind === 'box'" }],
            mark: { type: "bar", size: 28, cornerRadius: 2 },
            encoding: enc({
              y: { field: "q1", type: "quantitative" },
              y2: { field: "q3" },
              tooltip: [{ field: "x", title: labels.xTitle || "Group" }, { field: "n", title: "Rows with a value", format: "," }, { field: "nb", title: "Blank, left out", format: "," }, { field: "hi", title: "Upper whisker", format: ",.4~g" }, { field: "q3", title: "75th percentile", format: ",.4~g" }, { field: "med", title: "Median", format: ",.4~g" }, { field: "q1", title: "25th percentile", format: ",.4~g" }, { field: "lo", title: "Lower whisker", format: ",.4~g" }],
            }),
          },
          { transform: [{ filter: "datum.kind === 'box'" }], mark: { type: "tick", color: "white", size: 28, thickness: 2 }, encoding: enc({ y: { field: "med", type: "quantitative" } }) },
          // A group with no spread (one row, or all values equal) has a zero-height box: draw its median in ink so it stays visible.
          { transform: [{ filter: "datum.kind === 'box' && datum.q3 - datum.q1 <= 0" }], mark: { type: "tick", color: COLOR.ink, size: 28, thickness: 3 }, encoding: enc({ y: { field: "med", type: "quantitative" }, tooltip: [{ field: "x", title: labels.xTitle || "Group" }, { field: "n", title: "Rows", format: "," }, { field: "med", title: "Median", format: ",.4~g" }] }) },
          { transform: [{ filter: "datum.kind === 'outlier'" }], mark: { type: "point", color: COLOR.body, size: 18 }, encoding: enc({ y: { field: "y", type: "quantitative" }, tooltip: [{ field: "y", title: yr.field, format: ",.4~g" }] }) },
        ],
      });
      return { sql, spec, labels, fields: f({ x: "x", lo: "lo", q1: "q1", med: "med", q3: "q3", hi: "hi", n: "n", y: "y" }) };
    }
    case "heatmap": {
      const xr = needs(w.x, "Columns (x)");
      const yr = needs(w.y, "Rows (y)");
      const x = dimExpr(ctx, xr);
      const y = dimExpr(ctx, yr);
      const mea = measureExpr(ctx, w.color);
      const sql = `${pre} SELECT ${x} AS x, ${y} AS y, ${mea} AS c FROM base GROUP BY ALL ORDER BY x, y LIMIT ${MAX_MARKS + 1}`;
      const mt = w.color ? aggLabel(effectiveAgg(ctx, w.color)) : "Number of rows";
      const labels: ChartLabels = {
        title: w.format.title ?? `${mt} by ${xr.field} and ${yr.field}`,
        aggregation: `${mt} for each ${xr.field} × ${yr.field}`,
        xTitle: xT ?? xr.field,
        yTitle: yT ?? yr.field,
        colorTitle: mt,
        notes,
      };
      const spec = vlBase(labels, {
        mark: { type: "rect" },
        encoding: {
          x: { field: "x", type: "ordinal", title: labels.xTitle },
          y: { field: "y", type: "ordinal", title: labels.yTitle },
          color: { field: "c", type: "quantitative", title: labels.colorTitle, scale: { scheme: "blues" } },
          tooltip: [{ field: "x", title: labels.xTitle }, { field: "y", title: labels.yTitle }, { field: "c", title: mt, format: "," }],
        },
      });
      return { sql, spec, labels, fields: f({ x: "x", y: "y", c: "c" }) };
    }
    case "map": {
      const xr = needs(w.x, "Location (x)");
      const key = dimExpr(ctx, xr);
      const mea = measureExpr(ctx, w.color);
      const sql = `${pre} SELECT CAST(${key} AS VARCHAR) AS x, ${mea} AS c FROM base WHERE ${key} IS NOT NULL GROUP BY ALL LIMIT ${MAX_MARKS + 1}`;
      const mt = w.color ? aggLabel(effectiveAgg(ctx, w.color)) : "Number of rows";
      const labels: ChartLabels = {
        title: w.format.title ?? `${mt} by ${xr.field}`,
        aggregation: `${mt} for each ${xr.field}`,
        xTitle: xr.field,
        yTitle: "",
        colorTitle: mt,
        notes: [...notes, `Locations are matched to ${w.geo === "world_countries" ? "country names" : "US state names or two-letter codes"}. Unmatched names are listed below the map.`],
      };
      // The geography is joined client-side from bundled TopoJSON (no tile server, no network).
      const spec = vlBase(labels, { mark: { type: "geoshape", stroke: "#ffffff", strokeWidth: 0.5 }, projection: { type: w.geo === "world_countries" ? "equalEarth" : "albersUsa" } });
      return { sql, spec, labels, fields: f({ x: "x", c: "c" }) };
    }
    case "table": {
      const dims = [w.x, w.y, w.color, ...w.detail].filter(Boolean) as FieldRef[];
      if (!dims.length) throw new CompileError("Add fields to show in the table");
      const isMeasure = (r: FieldRef) => r.agg !== "none" || resolve(ctx, r.field).aggregate;
      const grouped = dims.some(isMeasure);
      const cols = dims.map((r, i) => `${isMeasure(r) ? measureExpr(ctx, r) : dimExpr(ctx, r)} AS ${ident(`f${i}`)}`);
      const sql = `${pre} SELECT ${cols.join(", ")} FROM base${grouped ? " GROUP BY ALL" : ""} ORDER BY ${dims.map((_, i) => ident(`f${i}`)).join(", ")} LIMIT ${TABLE_ROWS + 1}`;
      const labels: ChartLabels = {
        title: w.format.title ?? (grouped ? `${dims.filter(isMeasure).map((r) => aggLabel(r)).join(", ")} by ${dims.filter((r) => !isMeasure(r)).map((r) => r.field).join(", ") || "all rows"}` : `Rows of ${dims.map((r) => r.field).join(", ")}`),
        aggregation: grouped ? `Grouped by ${dims.filter((r) => !isMeasure(r)).map((r) => r.field).join(", ") || "all rows"}` : null,
        xTitle: "",
        yTitle: "",
        notes,
      };
      return { sql, spec: { columns: dims.map((r, i) => ({ key: `f${i}`, title: isMeasure(r) ? aggLabel(r) : r.field, numeric: isMeasure(r) || isNumeric(resolve(ctx, r.field)) })) }, labels, fields: f({}) };
    }
  }
}

function effectiveAgg(ctx: Ctx, r: FieldRef): FieldRef {
  if (r.agg !== "none") return r;
  const f = resolve(ctx, r.field);
  if (f.aggregate) return r;
  return { ...r, agg: isNumeric(f) ? "sum" : "count" };
}

function f(x: Partial<ChartQuery["fields"]>): ChartQuery["fields"] {
  return { x: undefined, y: undefined, c: undefined, x2: undefined, lo: undefined, q1: undefined, med: undefined, q3: undefined, hi: undefined, n: undefined, ...x };
}

function sortSql(sort: Worksheet["format"]["sort"], x: string, y: string): string {
  switch (sort) {
    case "asc":
      return `${y} ASC NULLS LAST, ${x}`;
    case "desc":
      return `${y} DESC NULLS LAST, ${x}`;
    case "x_desc":
      return `${x} DESC NULLS LAST`;
    default:
      return `${x} ASC NULLS LAST`;
  }
}

function vlSort(sort: Worksheet["format"]["sort"]): unknown {
  switch (sort) {
    case "asc":
      return "y";
    case "desc":
      return "-y";
    case "x_desc":
      return "descending";
    default:
      return "ascending";
  }
}

// UTC units: the engine runs in UTC and buildSpec hands Vega UTC instants, so a month is the same
// month on every viewer's clock (local units drew January as December west of UTC).
function vlTimeUnit(u: FieldRef["timeUnit"]): string | undefined {
  return u === "none" ? "utcyearmonthdate" : u === "year" ? "utcyear" : u === "quarter" ? "utcyearquarter" : u === "month" ? "utcyearmonth" : u === "week" ? "utcyearweek" : "utcyearmonthdate";
}

export function d3Format(f: Worksheet["format"]["numberFormat"]): string | undefined {
  return { auto: undefined, integer: ",.0f", decimal: ",.2f", percent: ".1%", currency: "$,.2f", compact: ".3~s" }[f];
}

function vlBase(labels: ChartLabels, body: Record<string, unknown>): Record<string, unknown> {
  return {
    $schema: "https://vega.github.io/schema/vega-lite/v6.json",
    data: { name: "table" },
    width: "container",
    height: "container",
    autosize: { type: "fit", contains: "padding" },
    ...body,
  };
}
