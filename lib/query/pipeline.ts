// Compiles a dataset (source/join/union + preparation steps) into one DuckDB SELECT.
// The same SQL runs in the browser (DuckDB-Wasm) and on the server (native DuckDB). PRD §7.3, §7.4, §10.
import type { Column, Condition, Dataset, Project, Step } from "@/lib/model/schema";
import { ident, lit, RID, str } from "./sql";
import { SQL_TYPE } from "./types";

export class CompileError extends Error {
  constructor(
    message: string,
    public stepId?: string,
  ) {
    super(message);
  }
}

export interface Relation {
  /** CTE definitions, in dependency order. */
  ctes: [name: string, sql: string][];
  /** Name of the final CTE. */
  name: string;
  /** Visible columns (excludes __rid). */
  columns: Column[];
}

export interface CompileOptions {
  /** Only apply steps [0, upTo). Defaults to the dataset cursor. */
  upTo?: number;
  /** Resolves output columns of a user SQL step. Required only when a dataset contains `sql` steps. */
  describe?: (sql: string) => Promise<Column[]>;
}

export interface CompiledDataset {
  sql: string;
  columns: Column[];
  /** Output columns after each applied step (index 0 = base). */
  stepColumns: Column[][];
}

const has = (cols: Column[], name: string) => cols.some((c) => c.name === name);
const need = (cols: Column[], name: string, stepId?: string) => {
  const c = cols.find((x) => x.name === name);
  if (!c) throw new CompileError(`Column "${name}" does not exist at this step`, stepId);
  return c;
};

export async function compileDataset(project: Project, datasetId: string, opts: CompileOptions = {}): Promise<CompiledDataset> {
  const stepColumns: Column[][] = [];
  const rel = await relationFor(project, datasetId, opts, new Set(), stepColumns, true);
  const sql = `WITH ${rel.ctes.map(([n, s]) => `${ident(n)} AS (${s})`).join(",\n")}\nSELECT * FROM ${ident(rel.name)}`;
  return { sql, columns: rel.columns, stepColumns };
}

async function relationFor(
  project: Project,
  datasetId: string,
  opts: CompileOptions,
  visiting: Set<string>,
  stepColumns: Column[][],
  top: boolean,
): Promise<Relation> {
  if (visiting.has(datasetId)) throw new CompileError("Datasets reference each other in a loop");
  visiting.add(datasetId);
  const ds = project.datasets.find((d) => d.id === datasetId);
  if (!ds) throw new CompileError(`Dataset ${datasetId} not found`);
  const prefix = `d_${ds.id}`;
  const ctes: [string, string][] = [];
  let columns: Column[];
  const baseName = `${prefix}_s0`;

  if (ds.base.kind === "source") {
    const sourceId = ds.base.sourceId;
    const src = project.sources.find((s) => s.id === sourceId);
    if (!src) throw new CompileError("Source not found");
    if (src.status === "missing") throw new CompileError(`Source "${src.name}" is missing. Relink or re-import it.`);
    columns = src.columns;
    ctes.push([baseName, `SELECT ${[RID, ...columns.map((c) => c.name)].map(ident).join(", ")} FROM ${ident(src.table)}`]);
  } else if (ds.base.kind === "join") {
    const j = ds.base;
    const L = await relationFor(project, j.left, { ...opts, upTo: undefined }, new Set(visiting), [], false);
    const R = await relationFor(project, j.right, { ...opts, upTo: undefined }, new Set(visiting), [], false);
    ctes.push(...L.ctes, ...R.ctes.filter(([n]) => !L.ctes.some(([m]) => m === n)));
    for (const k of j.on) {
      need(L.columns, k.left);
      need(R.columns, k.right);
    }
    const out: Column[] = [...L.columns];
    const rightSel: string[] = [];
    for (const c of R.columns) {
      const name = j.rename[c.name] ?? c.name;
      if (has(out, name)) throw new CompileError(`Column "${name}" exists on both sides. Rename it on the right side.`);
      out.push({ ...c, name });
      rightSel.push(`r.${ident(c.name)} AS ${ident(name)}`);
    }
    const on = j.on.map((k) => `l.${ident(k.left)} = r.${ident(k.right)}`).join(" AND ");
    const type = { inner: "INNER", left: "LEFT", right: "RIGHT", full: "FULL OUTER" }[j.type];
    ctes.push([
      baseName,
      `SELECT row_number() OVER (ORDER BY l.${ident(RID)} NULLS LAST, r.${ident(RID)} NULLS LAST) - 1 AS ${ident(RID)}, ${[
        ...L.columns.map((c) => `l.${ident(c.name)}`),
        ...rightSel,
      ].join(", ")} FROM ${ident(L.name)} l ${type} JOIN ${ident(R.name)} r ON ${on}`,
    ]);
    columns = out;
  } else {
    const parts: Relation[] = [];
    for (const id of ds.base.inputs) parts.push(await relationFor(project, id, { ...opts, upTo: undefined }, new Set(visiting), [], false));
    for (const p of parts) for (const c of p.ctes) if (!ctes.some(([n]) => n === c[0])) ctes.push(c);
    const out: Column[] = [];
    for (const p of parts)
      for (const c of p.columns) {
        const prev = out.find((x) => x.name === c.name);
        if (!prev) out.push(c);
        else if (prev.type !== c.type) prev.type = prev.type === "BIGINT" && c.type === "DOUBLE" ? "DOUBLE" : "VARCHAR";
      }
    const arms = parts.map(
      (p, i) =>
        `SELECT ${i} AS __part, ${ident(RID)} AS __prid, ${out
          .map((c) => (has(p.columns, c.name) ? `CAST(${ident(c.name)} AS ${SQL_TYPE[c.type]}) AS ${ident(c.name)}` : `CAST(NULL AS ${SQL_TYPE[c.type]}) AS ${ident(c.name)}`))
          .join(", ")} FROM ${ident(p.name)}`,
    );
    ctes.push([
      baseName,
      `SELECT row_number() OVER (ORDER BY __part, __prid) - 1 AS ${ident(RID)}, ${out.map((c) => ident(c.name)).join(", ")} FROM (${arms.join(" UNION ALL ")})`,
    ]);
    columns = out;
  }

  if (top) stepColumns.push(columns);
  const upTo = Math.min(opts.upTo ?? ds.cursor, ds.steps.length);
  let prev = baseName;
  for (let i = 0; i < upTo; i++) {
    const step = ds.steps[i]!;
    const name = `${prefix}_s${i + 1}`;
    const r = await compileStep(step, prev, columns, opts, ctes);
    ctes.push([name, r.sql]);
    columns = r.columns;
    prev = name;
    if (top) stepColumns.push(columns);
  }
  return { ctes, name: prev, columns };
}

function select(cols: Column[], override: Record<string, string> = {}, extra: string[] = []): string {
  return [ident(RID), ...cols.map((c) => (override[c.name] ? `${override[c.name]} AS ${ident(c.name)}` : ident(c.name))), ...extra].join(", ");
}

export function conditionSql(c: Condition, cols: Column[], stepId?: string): string {
  const col = need(cols, c.column, stepId);
  const x = ident(col.name);
  const v = c.value;
  switch (c.op) {
    case "is_null":
      return `${x} IS NULL`;
    case "not_null":
      return `${x} IS NOT NULL`;
    case "contains":
      return `contains(CAST(${x} AS VARCHAR), ${str(String(v ?? ""))})`;
    case "not_contains":
      return `NOT contains(coalesce(CAST(${x} AS VARCHAR), ''), ${str(String(v ?? ""))})`;
    case "starts_with":
      return `starts_with(CAST(${x} AS VARCHAR), ${str(String(v ?? ""))})`;
    case "in":
    case "not_in": {
      const vals = (c.values ?? []).filter((z) => z !== null);
      const hasNull = (c.values ?? []).includes(null);
      const parts: string[] = [];
      if (vals.length) parts.push(`${x} IN (${vals.map((z) => typed(z, col.type)).join(", ")})`);
      if (hasNull) parts.push(`${x} IS NULL`);
      const inner = parts.length ? `(${parts.join(" OR ")})` : "FALSE";
      return c.op === "in" ? inner : `NOT coalesce(${inner}, FALSE)`;
    }
    case "between":
      return `${x} BETWEEN ${typed(v ?? null, col.type)} AND ${typed(c.value2 ?? null, col.type)}`;
    default:
      return `${x} ${c.op} ${typed(v ?? null, col.type)}`;
  }
}

function typed(v: string | number | boolean | null, type: Column["type"]): string {
  if (v === null) return "NULL";
  if (type === "DATE" || type === "TIMESTAMP" || type === "TIME") return `CAST(${lit(String(v))} AS ${SQL_TYPE[type]})`;
  if ((type === "BIGINT" || type === "DOUBLE") && typeof v === "string") {
    const n = Number(v);
    if (!Number.isFinite(n)) throw new CompileError(`"${v}" is not a number`);
    return String(n);
  }
  return lit(v);
}

async function compileStep(
  step: Step,
  from: string,
  cols: Column[],
  opts: CompileOptions,
  priorCtes: [string, string][] = [],
): Promise<{ sql: string; columns: Column[] }> {
  const F = ident(from);
  const id = step.id;
  switch (step.op) {
    case "rename": {
      need(cols, step.column, id);
      if (step.to !== step.column && has(cols, step.to)) throw new CompileError(`A column named "${step.to}" already exists`, id);
      const next = cols.map((c) => (c.name === step.column ? { ...c, name: step.to } : c));
      const list = [ident(RID), ...cols.map((c) => (c.name === step.column ? `${ident(c.name)} AS ${ident(step.to)}` : ident(c.name)))];
      return { sql: `SELECT ${list.join(", ")} FROM ${F}`, columns: next };
    }
    case "cast": {
      const c = need(cols, step.column, id);
      const t = SQL_TYPE[step.to];
      let expr: string;
      if ((step.to === "DATE" || step.to === "TIMESTAMP") && step.format && c.type === "VARCHAR")
        expr = `CAST(try_strptime(CAST(${ident(c.name)} AS VARCHAR), ${str(step.format)}) AS ${t})`;
      else if (step.to === "BOOLEAN" && c.type === "VARCHAR")
        expr = `CASE lower(trim(${ident(c.name)})) WHEN 'true' THEN TRUE WHEN 't' THEN TRUE WHEN 'yes' THEN TRUE WHEN 'y' THEN TRUE WHEN '1' THEN TRUE WHEN 'false' THEN FALSE WHEN 'f' THEN FALSE WHEN 'no' THEN FALSE WHEN 'n' THEN FALSE WHEN '0' THEN FALSE ELSE NULL END`;
      else if ((step.to === "BIGINT" || step.to === "DOUBLE") && c.type === "VARCHAR")
        expr = `TRY_CAST(replace(replace(trim(${ident(c.name)}), ',', ''), '$', '') AS ${t})`;
      else expr = `TRY_CAST(${ident(c.name)} AS ${t})`;
      return {
        sql: `SELECT ${select(cols, { [c.name]: expr })} FROM ${F}`,
        columns: cols.map((x) => (x.name === c.name ? { name: x.name, type: step.to, rawType: t } : x)),
      };
    }
    case "trim": {
      const o: Record<string, string> = {};
      for (const n of step.columns) {
        const c = need(cols, n, id);
        if (c.type !== "VARCHAR") throw new CompileError(`Trim only applies to text columns; "${n}" is ${c.type.toLowerCase()}`, id);
        o[n] = `nullif(regexp_replace(trim(${ident(n)}), '\\s+', ' ', 'g'), '')`;
      }
      return { sql: `SELECT ${select(cols, o)} FROM ${F}`, columns: cols };
    }
    case "case": {
      const c = need(cols, step.column, id);
      if (c.type !== "VARCHAR") throw new CompileError("Case changes only apply to text columns", id);
      const x = ident(c.name);
      const expr =
        step.mode === "upper"
          ? `upper(${x})`
          : step.mode === "lower"
            ? `lower(${x})`
            : `array_to_string(list_transform(string_split(lower(${x}), ' '), lambda w: upper(w[1]) || w[2:]), ' ')`;
      return { sql: `SELECT ${select(cols, { [c.name]: expr })} FROM ${F}`, columns: cols };
    }
    case "replace": {
      const c = need(cols, step.column, id);
      const x = `CAST(${ident(c.name)} AS VARCHAR)`;
      const expr =
        step.match === "exact"
          ? `CASE WHEN ${x} = ${str(step.find)} THEN ${str(step.with)} ELSE ${x} END`
          : `replace(${x}, ${str(step.find)}, ${str(step.with)})`;
      const toType = c.type === "VARCHAR" ? expr : `TRY_CAST(${expr} AS ${SQL_TYPE[c.type]})`;
      return { sql: `SELECT ${select(cols, { [c.name]: toType })} FROM ${F}`, columns: cols };
    }
    case "fill_null": {
      const c = need(cols, step.column, id);
      const v = typed(step.value, c.type);
      return { sql: `SELECT ${select(cols, { [c.name]: `coalesce(${ident(c.name)}, ${v})` })} FROM ${F}`, columns: cols };
    }
    case "split": {
      const c = need(cols, step.column, id);
      for (const n of step.into) if (has(cols, n) && !(n === c.name && !step.keep)) throw new CompileError(`A column named "${n}" already exists`, id);
      const parts = step.into.map(
        (n, i) => `nullif(trim(string_split(CAST(${ident(c.name)} AS VARCHAR), ${str(step.delimiter)})[${i + 1}]), '') AS ${ident(n)}`,
      );
      const kept = step.keep ? cols : cols.filter((x) => x.name !== c.name);
      return {
        sql: `SELECT ${select(kept, {}, parts)} FROM ${F}`,
        columns: [...kept, ...step.into.map((n) => ({ name: n, type: "VARCHAR" as const }))],
      };
    }
    case "combine": {
      for (const n of step.columns) need(cols, n, id);
      if (has(cols, step.as) && !(!step.keep && step.columns.includes(step.as))) throw new CompileError(`A column named "${step.as}" already exists`, id);
      const expr = `concat_ws(${str(step.separator)}, ${step.columns.map((n) => `CAST(${ident(n)} AS VARCHAR)`).join(", ")}) AS ${ident(step.as)}`;
      const kept = step.keep ? cols : cols.filter((x) => !step.columns.includes(x.name));
      return { sql: `SELECT ${select(kept, {}, [expr])} FROM ${F}`, columns: [...kept, { name: step.as, type: "VARCHAR" }] };
    }
    case "filter": {
      const where = step.conditions.map((c) => `(${conditionSql(c, cols, id)})`).join(step.combine === "and" ? " AND " : " OR ");
      return { sql: `SELECT ${select(cols)} FROM ${F} WHERE coalesce(${where}, FALSE)`, columns: cols };
    }
    case "remove_columns": {
      for (const n of step.columns) need(cols, n, id);
      const kept = cols.filter((c) => !step.columns.includes(c.name));
      if (!kept.length) throw new CompileError("At least one column must remain", id);
      return { sql: `SELECT ${select(kept)} FROM ${F}`, columns: kept };
    }
    case "dedupe": {
      const keys = step.keys.length ? step.keys : cols.map((c) => c.name);
      for (const k of keys) need(cols, k, id);
      const order = step.keep === "first" ? "ASC" : "DESC";
      return {
        sql: `SELECT ${select(cols)} FROM ${F} QUALIFY row_number() OVER (PARTITION BY ${keys.map(ident).join(", ")} ORDER BY ${ident(RID)} ${order}) = 1`,
        columns: cols,
      };
    }
    case "cluster_merge": {
      const c = need(cols, step.column, id);
      if (c.type !== "VARCHAR") throw new CompileError("Cluster merges only apply to text columns", id);
      const x = ident(c.name);
      const whens = step.clusters.map((k) => `WHEN ${x} IN (${k.values.map(str).join(", ")}) THEN ${str(k.to)}`).join(" ");
      return { sql: `SELECT ${select(cols, { [c.name]: `CASE ${whens} ELSE ${x} END` })} FROM ${F}`, columns: cols };
    }
    case "sql": {
      if (!opts.describe) throw new CompileError("SQL steps need the engine to resolve their columns", id);
      // The user's statement sees the previous step as `input`. Shape-checked before it gets here.
      const user = step.sql.trim().replace(/;+\s*$/, "");
      const inner = `WITH input AS (SELECT * EXCLUDE (${ident(RID)}) FROM ${F}) ${user}`;
      const withPrior = priorCtes.map(([n, q]) => `${ident(n)} AS (${q})`).join(",\n");
      const described = await opts.describe(`WITH ${withPrior} SELECT * FROM (${inner}) LIMIT 0`);
      const out = described.filter((c) => c.name !== RID);
      return {
        sql: `SELECT row_number() OVER () - 1 AS ${ident(RID)}, ${out.map((c) => ident(c.name)).join(", ")} FROM (${inner})`,
        columns: out,
      };
    }
  }
}

/** Human-readable one-line summary of a step, used in history and the audit trail. */
export function describeStep(step: Step): string {
  switch (step.op) {
    case "rename":
      return `Rename ${step.column} → ${step.to}`;
    case "cast":
      return `Change ${step.column} to ${step.to.toLowerCase()}${step.format ? ` (${step.format})` : ""}`;
    case "trim":
      return `Trim spaces in ${step.columns.join(", ")}`;
    case "case":
      return `Make ${step.column} ${step.mode === "title" ? "Title Case" : step.mode + "case"}`;
    case "replace":
      return `Replace ${step.match === "exact" ? "" : "text "}"${step.find}" with "${step.with}" in ${step.column}`;
    case "fill_null":
      return `Fill blanks in ${step.column} with ${JSON.stringify(step.value)}`;
    case "split":
      return `Split ${step.column} on "${step.delimiter}" into ${step.into.join(", ")}`;
    case "combine":
      return `Combine ${step.columns.join(" + ")} into ${step.as}`;
    case "filter":
      return `Keep rows where ${step.conditions.map((c) => `${c.column} ${c.op.replace("_", " ")}${c.value !== undefined ? ` ${JSON.stringify(c.value)}` : ""}${c.values ? ` [${c.values.length}]` : ""}`).join(` ${step.combine} `)}`;
    case "remove_columns":
      return `Remove ${step.columns.join(", ")}`;
    case "dedupe":
      return `Remove duplicate rows${step.keys.length ? ` by ${step.keys.join(", ")}` : ""}, keep ${step.keep}`;
    case "cluster_merge":
      return `Merge ${step.clusters.length} similar-value group${step.clusters.length === 1 ? "" : "s"} in ${step.column}`;
    case "sql":
      return "Custom SQL step";
  }
}

export function datasetOf(project: Project, id: string): Dataset {
  const d = project.datasets.find((x) => x.id === id);
  if (!d) throw new CompileError("Dataset not found");
  return d;
}
