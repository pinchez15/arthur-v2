// Project manifest: one schema for local (IndexedDB) and server (Postgres jsonb) projects.
// PRD §10. Versioned so stored projects can be migrated.
import { z } from "zod";

export const MANIFEST_VERSION = 1;

export const ColumnType = z.enum(["VARCHAR", "BIGINT", "DOUBLE", "BOOLEAN", "DATE", "TIMESTAMP", "TIME", "OTHER"]);
export type ColumnType = z.infer<typeof ColumnType>;

export const Column = z.object({
  name: z.string().min(1),
  type: ColumnType,
  /** Original engine type string, e.g. DECIMAL(10,2), for display. */
  rawType: z.string().optional(),
});
export type Column = z.infer<typeof Column>;

export const ImportOptions = z.object({
  format: z.enum(["csv", "tsv", "parquet", "json", "xlsx"]),
  delimiter: z.string().max(4).optional(),
  header: z.boolean().default(true),
  /** strftime-style date format override, e.g. %d/%m/%Y for day-first locales. */
  dateFormat: z.string().max(32).optional(),
  sheet: z.string().optional(),
  /** Text that means "blank", e.g. NA, N/A, null. */
  nullValues: z.array(z.string().max(16)).max(8).default([]),
  /** User type overrides by column name. */
  types: z.record(z.string(), ColumnType).default({}),
});
export type ImportOptions = z.infer<typeof ImportOptions>;

export const Source = z.object({
  id: z.string(),
  name: z.string(),
  fileName: z.string(),
  size: z.number().nonnegative(),
  sha256: z.string().optional(),
  lastModified: z.number().optional(),
  options: ImportOptions,
  /** Engine table holding the imported rows (local: OPFS DuckDB; server: source.duckdb). */
  table: z.string(),
  columns: z.array(Column),
  rowCount: z.number().nonnegative(),
  /** Local mode: whether a copy lives in browser storage. Server mode: always true. */
  stored: z.boolean(),
  status: z.enum(["ready", "missing", "ingesting", "error"]),
  error: z.string().optional(),
  addedAt: z.number(),
  /** Version bumps on re-import or relink so exports can detect stale data. */
  version: z.number().int().positive().default(1),
});
export type Source = z.infer<typeof Source>;

// ---------- preparation steps (PRD §7.3) ----------

const FilterOp = z.enum(["=", "!=", "<", "<=", ">", ">=", "contains", "not_contains", "starts_with", "is_null", "not_null", "in", "not_in", "between"]);
export type FilterOp = z.infer<typeof FilterOp>;

export const Condition = z.object({
  column: z.string(),
  op: FilterOp,
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
  values: z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
  value2: z.union([z.string(), z.number()]).optional(),
});
export type Condition = z.infer<typeof Condition>;

const base = { id: z.string(), at: z.number(), label: z.string().optional() };

export const Step = z.discriminatedUnion("op", [
  z.object({ ...base, op: z.literal("rename"), column: z.string(), to: z.string().min(1) }),
  z.object({ ...base, op: z.literal("cast"), column: z.string(), to: ColumnType, format: z.string().optional() }),
  z.object({ ...base, op: z.literal("trim"), columns: z.array(z.string()).min(1) }),
  z.object({ ...base, op: z.literal("case"), column: z.string(), mode: z.enum(["upper", "lower", "title"]) }),
  z.object({
    ...base,
    op: z.literal("replace"),
    column: z.string(),
    find: z.string(),
    with: z.string(),
    match: z.enum(["exact", "contains"]),
  }),
  z.object({ ...base, op: z.literal("fill_null"), column: z.string(), value: z.union([z.string(), z.number(), z.boolean()]) }),
  z.object({
    ...base,
    op: z.literal("split"),
    column: z.string(),
    delimiter: z.string().min(1),
    into: z.array(z.string().min(1)).min(2).max(12),
    keep: z.boolean(),
  }),
  z.object({
    ...base,
    op: z.literal("combine"),
    columns: z.array(z.string()).min(2),
    separator: z.string(),
    as: z.string().min(1),
    keep: z.boolean(),
  }),
  z.object({ ...base, op: z.literal("filter"), conditions: z.array(Condition).min(1), combine: z.enum(["and", "or"]) }),
  z.object({ ...base, op: z.literal("remove_columns"), columns: z.array(z.string()).min(1) }),
  z.object({ ...base, op: z.literal("dedupe"), keys: z.array(z.string()), keep: z.enum(["first", "last"]) }),
  z.object({
    ...base,
    op: z.literal("cluster_merge"),
    column: z.string(),
    method: z.string(),
    /** Only clusters the user approved. Each maps several raw values to one canonical value. */
    clusters: z.array(z.object({ values: z.array(z.string()).min(2), to: z.string(), /** Rows the cluster held when it was reviewed. */ rows: z.number().optional() })).min(1),
  }),
  z.object({ ...base, op: z.literal("sql"), sql: z.string().min(1) }),
]);
export type Step = z.infer<typeof Step>;
export type StepOp = Step["op"];

export const DatasetBase = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("source"), sourceId: z.string() }),
  z.object({
    kind: z.literal("join"),
    left: z.string(),
    right: z.string(),
    type: z.enum(["inner", "left", "right", "full"]),
    on: z.array(z.object({ left: z.string(), right: z.string() })).min(1),
    /** Right-side columns renamed to resolve collisions. */
    rename: z.record(z.string(), z.string()).default({}),
  }),
  z.object({ kind: z.literal("union"), inputs: z.array(z.string()).min(2) }),
]);
export type DatasetBase = z.infer<typeof DatasetBase>;

export const CalcField = z.object({ id: z.string(), name: z.string().min(1), expr: z.string().min(1) });
export type CalcField = z.infer<typeof CalcField>;

export const Dataset = z.object({
  id: z.string(),
  name: z.string(),
  base: DatasetBase,
  steps: z.array(Step),
  /** Steps [0, cursor) are applied. Undo moves the cursor back; a new step truncates the redo tail. */
  cursor: z.number().int().nonnegative(),
  calcFields: z.array(CalcField).default([]),
});
export type Dataset = z.infer<typeof Dataset>;

// ---------- worksheets (PRD §7.5) ----------

export const Aggregate = z.enum(["sum", "avg", "median", "min", "max", "count", "count_distinct", "none"]);
export type Aggregate = z.infer<typeof Aggregate>;

export const TimeUnit = z.enum(["year", "quarter", "month", "week", "day", "none"]);
export type TimeUnit = z.infer<typeof TimeUnit>;

export const FieldRef = z.object({
  field: z.string(),
  agg: Aggregate.default("none"),
  timeUnit: TimeUnit.default("none"),
});
export type FieldRef = z.infer<typeof FieldRef>;

export const ChartType = z.enum([
  "bar",
  "stacked_bar",
  "line",
  "area",
  "scatter",
  "histogram",
  "boxplot",
  "heatmap",
  "map",
  "table",
]);
export type ChartType = z.infer<typeof ChartType>;

export const WorksheetFilter = z.discriminatedUnion("kind", [
  z.object({ id: z.string(), kind: z.literal("values"), field: z.string(), values: z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])), exclude: z.boolean().default(false) }),
  z.object({ id: z.string(), kind: z.literal("range"), field: z.string(), min: z.number().nullable(), max: z.number().nullable() }),
  z.object({ id: z.string(), kind: z.literal("date_range"), field: z.string(), from: z.string().nullable(), to: z.string().nullable() }),
  z.object({ id: z.string(), kind: z.literal("top_n"), field: z.string(), n: z.number().int().positive().max(1000), by: FieldRef, direction: z.enum(["top", "bottom"]) }),
]);
export type WorksheetFilter = z.infer<typeof WorksheetFilter>;

/** Most focus values a chart can hold. The UI stops at this many (lib/story toggleFocus). */
export const MAX_FOCUS = 20;
/** Brief field lengths. The story view's inputs use these as maxLength. */
export const BRIEF_LIMITS = { audience: 500, action: 500, mainPoint: 1000 } as const;

export const ChartFormat = z.object({
  title: z.string().optional(),
  subtitle: z.string().optional(),
  xTitle: z.string().optional(),
  yTitle: z.string().optional(),
  sort: z.enum(["none", "asc", "desc", "x_asc", "x_desc"]).default("none"),
  numberFormat: z.enum(["auto", "integer", "decimal", "percent", "currency", "compact"]).default("auto"),
  palette: z.enum(["categorical", "sequential", "diverging"]).default("categorical"),
  showLabels: z.boolean().default(false),
  nulls: z.enum(["show", "hide"]).default("show"),
  binCount: z.number().int().min(2).max(200).optional(),
  color: z.string().optional(),
  /**
   * Story style (PRD §7.9). On for new worksheets; absent on sheets saved before it existed, which keep
   * the standard theme so their saved exports stay current (export fingerprints hash the format).
   */
  story: z.boolean().optional(),
  /** Category or series values the chart is about. Story style gives them the accent; the rest go gray. */
  focus: z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])).max(MAX_FOCUS).optional(),
});
export type ChartFormat = z.infer<typeof ChartFormat>;

export const Worksheet = z.object({
  id: z.string(),
  name: z.string(),
  group: z.string().optional(),
  datasetId: z.string(),
  chart: ChartType,
  x: FieldRef.optional(),
  y: FieldRef.optional(),
  color: FieldRef.optional(),
  /** Table/crosstab columns, or map geo key in x. */
  detail: z.array(FieldRef).default([]),
  filters: z.array(WorksheetFilter).default([]),
  format: ChartFormat.default({ sort: "none", numberFormat: "auto", palette: "categorical", showLabels: false, nulls: "show" }),
  /** Map-only: which bundled geography. */
  geo: z.enum(["us_states", "world_countries"]).optional(),
  notes: z.string().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type Worksheet = z.infer<typeof Worksheet>;

// ---------- story outline (PRD §7.7) ----------

export const StoryPoint = z.object({
  id: z.string(),
  worksheetId: z.string(),
  /** The sheet's filters when the point was saved (PRD §7.7 "saved filtered state"). When present, the point shows this state instead of the sheet's current filters. */
  filters: z.array(WorksheetFilter).default([]),
  title: z.string(),
  text: z.string().default(""),
  sourceNote: z.string().default(""),
  caveats: z.string().default(""),
  /**
   * The chart exactly as it was when the point was saved (PRD §7.7): the worksheet (encodings,
   * filters, formatting) and every dataset's steps and calculated fields. The point renders from
   * this, not from the live sheet. Source versions record which data it was drawn from.
   */
  snapshot: z
    .object({
      at: z.number(),
      worksheet: Worksheet,
      datasets: z.array(Dataset),
      sources: z.array(z.object({ id: z.string(), version: z.number(), sha256: z.string().optional() })),
      /**
       * The chart's result when saved: the compiled chart (spec, labels) and its values, at most
       * 5,000 marks. With it, the point never re-queries, so a relink or edit can't change it.
       */
      result: z.object({ query: z.record(z.string(), z.unknown()), values: z.array(z.record(z.string(), z.unknown())), truncated: z.boolean() }).optional(),
    })
    .optional(),
});
export type StoryPoint = z.infer<typeof StoryPoint>;
export type StorySnapshot = NonNullable<StoryPoint["snapshot"]>;

/** The state a story point pins: the worksheet, all datasets (a sheet may build on joins), source versions. */
export function storySnapshot(p: { worksheets: Worksheet[]; datasets: Dataset[]; sources: Source[] }, worksheetId: string): StorySnapshot | undefined {
  const w = p.worksheets.find((x) => x.id === worksheetId);
  if (!w) return undefined;
  return structuredClone({ at: Date.now(), worksheet: w, datasets: p.datasets, sources: p.sources.map((s) => ({ id: s.id, version: s.version, sha256: s.sha256 })) });
}

/** What changed since a point was saved: the sheet or its preparation, and/or the data behind it. */
export function storyDrift(p: { worksheets: Worksheet[]; datasets: Dataset[]; sources: Source[] }, snap: StorySnapshot): { sheet: boolean; data: boolean } {
  const w = p.worksheets.find((x) => x.id === snap.worksheet.id);
  const shape = (x: Worksheet) => JSON.stringify({ ...x, name: undefined, notes: undefined, updatedAt: undefined });
  const prep = (ds: Dataset[]) => JSON.stringify(ds.map((d) => [d.id, d.base, d.steps.slice(0, d.cursor), d.calcFields]));
  const sheet = !w || shape(w) !== shape(snap.worksheet) || prep(p.datasets) !== prep(snap.datasets);
  const data = snap.sources.some((s) => {
    const live = p.sources.find((x) => x.id === s.id);
    if (!live) return true;
    // Same content relinked keeps the point's numbers; compare content where both have a hash.
    return s.sha256 && live.sha256 ? s.sha256 !== live.sha256 : live.version !== s.version;
  });
  return { sheet, data };
}

export const ExportRecord = z.object({
  id: z.string(),
  worksheetId: z.string(),
  at: z.number(),
  format: z.enum(["png", "svg"]),
  /** Hash of worksheet definition + source versions at export time; differs => stale. */
  fingerprint: z.string(),
  /** Hash of the exact values the image was drawn from (the displayed result snapshot). */
  resultHash: z.string().optional(),
  fileName: z.string(),
});
export type ExportRecord = z.infer<typeof ExportRecord>;

export const AuditEntry = z.object({
  at: z.number(),
  datasetId: z.string(),
  stepId: z.string().optional(),
  action: z.enum(["apply", "undo", "redo", "remove", "import", "relink", "join", "union"]),
  op: z.string(),
  summary: z.string(),
  rowsBefore: z.number().nullable(),
  rowsAfter: z.number().nullable(),
  /** Cells this step changed in its column, when the preview measured it. */
  valuesChanged: z.number().nullable().optional(),
  reversible: z.boolean(),
});
export type AuditEntry = z.infer<typeof AuditEntry>;

/**
 * Every new worksheet starts here, so story style is on for all of them (PRD §7.9, §11 gate), whoever
 * creates it: the app, the server or an agent. An explicit `story: false` from the caller is kept.
 */
export function newWorksheet(init: Partial<Worksheet> & { id: string; datasetId: string; name: string; now: number }): Worksheet {
  const { now, ...w } = init;
  const format = { sort: "none" as const, numberFormat: "auto" as const, palette: "categorical" as const, showLabels: false, nulls: "show" as const, ...w.format };
  return { chart: "bar", detail: [], filters: [], ...w, format: { ...format, story: format.story ?? true }, createdAt: now, updatedAt: now };
}

export const Assignment = z.object({
  enabled: z.boolean(),
  prompt: z.string().default(""),
  /** Guided rail progress, keyed by step id. */
  done: z.record(z.string(), z.boolean()).default({}),
});
export type Assignment = z.infer<typeof Assignment>;

/** The author's story brief (PRD §7.9). Written by the author; Truefield never fills it in. */
export const StoryBrief = z.object({
  audience: z.string().max(BRIEF_LIMITS.audience).default(""),
  action: z.string().max(BRIEF_LIMITS.action).default(""),
  mainPoint: z.string().max(BRIEF_LIMITS.mainPoint).default(""),
});
export type StoryBrief = z.infer<typeof StoryBrief>;

export const Project = z.object({
  manifestVersion: z.literal(MANIFEST_VERSION),
  id: z.string(),
  name: z.string().min(1).max(120),
  mode: z.enum(["local", "server"]),
  createdAt: z.number(),
  updatedAt: z.number(),
  notes: z.string().default(""),
  assignment: Assignment.default({ enabled: false, prompt: "", done: {} }),
  sources: z.array(Source).default([]),
  datasets: z.array(Dataset).default([]),
  worksheets: z.array(Worksheet).default([]),
  brief: StoryBrief.default({ audience: "", action: "", mainPoint: "" }),
  story: z.array(StoryPoint).default([]),
  exports: z.array(ExportRecord).default([]),
  audit: z.array(AuditEntry).default([]),
});
export type Project = z.infer<typeof Project>;

export function newId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `${prefix}_${Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 12)}`;
}

export function emptyProject(name: string, mode: "local" | "server", id = newId("prj")): Project {
  const now = Date.now();
  return Project.parse({ manifestVersion: MANIFEST_VERSION, id, name, mode, createdAt: now, updatedAt: now });
}

