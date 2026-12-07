# Rival solution: story method engine (PRD §7.9)

## Decision in one paragraph

Add a pure `lib/story/` library with four files (`rules.ts`, `facts.ts`, `style.ts`, `check.ts`) and wire it in at three points: the schema (`format.story`, `format.focus`, `project.brief`), the end of `buildSpec` (one guarded call), and three small UI hooks (Format switch + focus chips, a Check tab on the sheet, a brief + story check card on the story view). Story style is a **post-transform of the finished Vega-Lite spec**: it reads the spec and the rows `buildSpec` already has, and returns a new spec. When it is off, `buildSpec` returns the very object it returned before, so the off path is byte-for-byte the old spec. The check is a function of the worksheet, its compiled spec/labels and its result rows. Both are deterministic and never touch the query or the numbers (§7.9, §9).

**Old worksheets keep the standard theme. New ones get story style.** `format.story` and `format.focus` are `optional()` with **no zod default**, and "absent" means off. Three reasons, all from the PRD:
1. **§7.7 story snapshots.** A point pins its worksheet "exactly as it was when the point was saved" and renders from it. A default of `true` would restyle every saved point on reopen.
2. **§7.8 export staleness.** `fingerprint()` hashes `JSON.stringify(def)`, and `def` includes `format`. Any zod default (even `false`) adds a key on parse and changes every old fingerprint. Every past export would then be flagged stale with nothing changed. With an absent key the hash stays the same.
3. **§11 gate** is "on for every **new** worksheet." That holds because all creation goes through a new `newWorksheet()` factory in the model that sets `story: true`. Old sheets get a `clutter.style_off` finding whose fix is the one switch, so the method still reaches them (§3 goal 1: opt out, not opt in).

`MANIFEST_VERSION` stays 1. Every addition is optional or defaulted, so there is nothing to migrate.

## 1. Schema (`lib/model/schema.ts`)

```ts
/** A category or series value as it comes back from the engine (lib/engine/result.ts Cell). */
export const FocusValue = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export const ChartFormat = z.object({
  /* ...existing fields unchanged... */
  /**
   * Story style (PRD §7.9). New worksheets set true via newWorksheet(). Absent = saved before the
   * engine = standard theme. No zod default on purpose: a default adds a key on parse, which would
   * change export fingerprints (§7.8) and restyle pinned story points (§7.7).
   */
  story: z.boolean().optional(),
  /** Values that take the accent: series values when Color splits the chart, else category values. */
  focus: z.array(FocusValue).max(20).optional(),
});

export const StoryBrief = z.object({
  audience: z.string().max(2000).default(""),
  action: z.string().max(2000).default(""),
  mainPoint: z.string().max(2000).default(""),
});
export type StoryBrief = z.infer<typeof StoryBrief>;

export const Project = z.object({
  /* ...existing... */
  brief: StoryBrief.default({ audience: "", action: "", mainPoint: "" }),
  /* ... */
});

export const DEFAULT_FORMAT: ChartFormat = { sort: "none", numberFormat: "auto", palette: "categorical", showLabels: false, nulls: "show", story: true };

/** The one place a worksheet is born, so the §11 "story style on for new worksheets" gate has one owner (store, and later server/MCP). */
export function newWorksheet(init: Partial<Worksheet> & { id: string; datasetId: string; name: string; now: number }): Worksheet {
  const { now, ...w } = init;
  return {
    chart: "bar", detail: [], filters: [], ...w,
    format: { ...DEFAULT_FORMAT, ...w.format, story: w.format?.story ?? true },
    createdAt: now, updatedAt: now,
  };
}
export const storyOn = (w: Pick<Worksheet, "format">) => w.format.story === true;
```

`lib/store/workspace.ts` `addWorksheet` becomes `p.worksheets.push(newWorksheet({ id, now, name: w.name ?? \`Sheet ${n}\`, ...w }))`. `duplicateWorksheet` is unchanged: a copy keeps the source's setting, because it is the same chart.

The `Worksheet.format` zod default (for manifests with no `format` at all) stays as it is, without `story`.

## 2. `lib/story/` API

```ts
// lib/story/index.ts
export { ENGINE_VERSION, RULES, LIMITS, score } from "./rules";
export type { Finding, CheckResult, Severity, RuleId, Target } from "./rules";
export { storyStyle, STORY_GRAY } from "./style";
export { checkChart, checkStory } from "./check";
export { labelAngle, focusCandidates } from "./facts";
```

Imports allowed inside `lib/story/`: `@/lib/model/schema` (zod), `@/lib/design/tokens`, and a type-only import of `ChartLabels` from `@/lib/query/chart`. No React, Vega, DOM, network, `Date.now`, `Math.random` or locale functions. A test enforces this (§9).

### 2.1 `rules.ts`: versioned rules and scoring

```ts
export const ENGINE_VERSION = "1.0.0";
export type Severity = "high" | "medium" | "low";
export const WEIGHT: Record<Severity, number> = { high: 15, medium: 8, low: 3 };
/** Every threshold a message may mention. The gate test allows no other numerals. */
export const LIMITS = { colors: 5, unsortedBars: 4, stackedSegments: 3, briefSentences: 2, briefWords: 40, storyPoints: 10, directLabels: 5 } as const;

export const RULES = [
  { id: "title.takeaway",     appliesTo: "chart", severity: "high" },
  { id: "focus.none",         appliesTo: "chart", severity: "medium" },
  { id: "color.too_many",     appliesTo: "chart", severity: "medium" },
  { id: "clutter.style_off",  appliesTo: "chart", severity: "medium" },
  { id: "sort.unsorted",      appliesTo: "chart", severity: "low" },
  { id: "type.stacked_many",  appliesTo: "chart", severity: "medium" },
  { id: "type.order_implied", appliesTo: "chart", severity: "high" },
  { id: "labels.angled",      appliesTo: "chart", severity: "low" },
  { id: "brief.missing",      appliesTo: "story", severity: "high" },
  { id: "brief.long",         appliesTo: "story", severity: "medium" },
  { id: "story.headlines",    appliesTo: "story", severity: "medium" },
  { id: "story.length",       appliesTo: "story", severity: "medium" },
] as const;
export type RuleId = (typeof RULES)[number]["id"];
export const SEVERITY = Object.fromEntries(RULES.map((r) => [r.id, r.severity])) as Record<RuleId, Severity>;

export type Target =
  | { kind: "worksheet"; id: string }
  | { kind: "brief"; field: "audience" | "action" | "mainPoint" }
  | { kind: "point"; id: string }
  | { kind: "story" };
export interface Finding { rule: RuleId; severity: Severity; message: string; fix: string; target: Target }
export interface CheckResult { engineVersion: string; score: number; findings: Finding[] }

export const score = (fs: { severity: Severity }[]) => Math.max(0, 100 - fs.reduce((a, f) => a + WEIGHT[f.severity], 0));
export const result = (findings: Finding[]): CheckResult => ({ engineVersion: ENGINE_VERSION, score: score(findings), findings });
```

How severities map to the §7.9 definitions:
- **high** means the chart cannot make a point: no takeaway headline, a false order implied, no brief.
- **medium** means the point is harder to see.
- **low** means polish.

Findings come out in RULES order, then in story order. Nothing is sorted by locale.

### 2.2 `facts.ts`: what the rules and the style both read

```ts
type Row = Record<string, unknown>;
type Enc = Record<string, Record<string, unknown> | undefined>;
/** Charts where Color is a categorical split and a value can take the accent. */
export const FOCUSABLE = new Set<ChartType>(["bar", "stacked_bar", "line", "area", "scatter"]);

export const same = (a: unknown, b: unknown) => a === b || (a != null && b != null && String(a) === String(b));
export function distinct(values: Row[], field: string): unknown[] {           // first-seen order, deterministic
  const out: unknown[] = [];
  for (const v of values) { const k = v[field] ?? null; if (!out.some((o) => same(o, k))) out.push(k); }
  return out;
}
export const layersOf = (spec: Row): Row[] => [spec, ...((spec.layer as Row[] | undefined) ?? [])].filter((l) => l.encoding);

/** Moved here from render.ts angleLabels so the check and the drawing agree exactly. */
export function labelAngle(labels: string[]): 0 | -40 {
  const set = new Set(labels);
  const longest = Math.max(0, ...[...set].map((l) => l.length));
  return set.size <= 6 || (set.size <= 12 && longest <= 8) ? 0 : -40;
}

/** Categories are ordered when the axis is time or numbers (bar dims of numbers compile to "ordinal", so check the rows). */
export function isOrdered(spec: Row, values: Row[]): boolean {
  const dim = Object.values((layersOf(spec)[0]?.encoding ?? {}) as Enc).find((e) => e?.field === "x");
  return dim?.type === "temporal" || dim?.type === "quantitative" || values.every((v) => v.x == null || typeof v.x === "number");
}

/** The values the author can focus: series when Color splits the chart, else bars' categories. */
export function focusCandidates(w: Worksheet, values: Row[]): unknown[] {
  if (!FOCUSABLE.has(w.chart)) return [];
  if (w.color) return distinct(values, "c");
  return w.chart === "bar" ? distinct(values, "x") : [];
}
```

`render.ts` `angleLabels` keeps its code but calls `labelAngle([...labels])` in place of its inline expression. The identity snapshot (§5) proves this changes nothing.

### 2.3 `style.ts`: the story-style spec transform

```ts
import { CHART, COLOR } from "@/lib/design/tokens";
export const STORY_GRAY = COLOR.hairlineStrong;            // #a1a1a1: context marks recede
const LABELLED = new Set<ChartType>(["line", "area", "stacked_bar"]);   // direct labels replace the legend

export interface StyleInput { chart: ChartType; format: Pick<ChartFormat, "focus" | "sort" | "color">; split: boolean; values: Row[] }

/** Pure: returns a new spec. Never touches data, the query, field names, aggregates or stack offsets. */
export function storyStyle(input: Row, s: StyleInput): Row {
  const spec = structuredClone(input);
  if (s.chart === "table") return spec;
  const accent = /^#[0-9a-f]{6}$/i.test(s.format.color ?? "") ? s.format.color! : CHART.categorical[0]!;
  declutter(spec);
  if (!FOCUSABLE.has(s.chart)) { markColor(spec, accent); return spec; }      // histogram, boxplot: one series; heatmap/map keep their data scale

  const key = s.split ? "c" : "x";
  const domain = distinct(s.values, key);
  const focus = s.format.focus ?? [];
  const single = s.split ? domain.length <= 1 : s.chart !== "bar" || domain.length <= 1;
  if (single) markColor(spec, accent);                                         // one series is its own focus
  else {
    // Gray by default, accent on focus. No focus = every mark gray: one color, never a rainbow.
    const range = domain.map((v) => (focus.some((f) => same(f, v)) ? accent : STORY_GRAY));
    const direct = s.split && LABELLED.has(s.chart) && domain.length <= LIMITS.directLabels;
    const enc = (layersOf(spec)[0]!.encoding ?? {}) as Enc;
    enc.color = { ...(enc.color ?? { field: key, type: "nominal" }), scale: { domain, range }, ...(direct || !s.split ? { legend: null } : {}) };
    sortBars(spec, s);
    if (direct) directLabels(spec, s.chart, domain, range);
    return spec;
  }
  sortBars(spec, s);
  return spec;
}

function declutter(spec: Row) {
  const c = spec.config as Record<string, Record<string, unknown>>;
  c.axis = { ...c.axis, grid: false };                                         // gridlines carry no information
  c.axisQuantitative = { ...c.axisQuantitative, grid: false, domain: false, ticks: false };  // value-axis line and ticks: none
  c.axisBand = { ...c.axisBand, grid: false, ticks: false };                   // keep the band domain: it is the bars' baseline
  c.view = { stroke: null };                                                   // no chart border
}

function markColor(spec: Row, color: string) {
  const c = spec.config as Record<string, Record<string, unknown>>;
  c.bar!.fill = color; c.rect!.fill = color; c.area!.fill = color; c.point!.fill = color; c.line!.stroke = color;
}

/** Unordered bars, author left sort at "none": order by total, largest first. An explicit array, because layered specs drop op:"sum" sorts. */
function sortBars(spec: Row, s: StyleInput) {
  if (!(s.chart === "bar" || s.chart === "stacked_bar") || s.format.sort !== "none" || isOrdered(spec, s.values)) return;
  const tot = new Map<unknown, { t: number; i: number }>();
  s.values.forEach((v, i) => {
    if (v.x == null) return;                                                   // blank sorts last (VL puts unlisted values at the end)
    const e = tot.get(v.x) ?? { t: 0, i }; const y = Number(v.y);
    tot.set(v.x, { t: e.t + (Number.isFinite(y) ? y : 0), i: e.i });
  });
  const order = [...tot.entries()].sort((a, b) => b[1].t - a[1].t || a[1].i - b[1].i).map(([k]) => k);
  for (const l of layersOf(spec)) for (const e of Object.values(l.encoding as Enc)) if (e?.field === "x" && e.type !== "temporal") e.sort = order;
}

function directLabels(spec: Row, chart: ChartType, domain: unknown[], range: string[]) {
  if (!spec.layer) { spec.layer = [{ mark: spec.mark, encoding: spec.encoding }]; delete spec.mark; delete spec.encoding; }
  const layers = spec.layer as Row[];
  const enc = layers[0]!.encoding as Enc;
  const dimCh = Object.keys(enc).find((k) => enc[k]?.field === "x")!;
  const meaCh = Object.keys(enc).find((k) => enc[k]?.field === "y" && enc[k]?.type === "quantitative")!;
  const { title: _t, axis: _a, ...dim } = enc[dimCh]!;
  const label = { calculate: "datum.c === null ? '(blank)' : '' + datum.c", as: "__label" };
  const inside = chart !== "line";
  let transform: Row[];
  if (inside) {
    enc.order = { field: "c", sort: "ascending" };                             // pin stack order so the label stack below matches
    transform = [
      { filter: "isValid(datum.y)" },
      { stack: "y", groupby: ["x"], sort: [{ field: "c", order: "ascending" }], as: ["__y0", "__y1"] },
      { calculate: "(datum.__y0 + datum.__y1) / 2", as: "__ym" },
      ...(chart === "stacked_bar"
        ? [{ joinaggregate: [{ op: "sum", field: "y", as: "__t" }], groupby: ["x"] }, { joinaggregate: [{ op: "max", field: "__t", as: "__tmax" }] }, { filter: "datum.__t === datum.__tmax" }]   // label the tallest bar: most room
        : [{ window: [{ op: "row_number", as: "__r" }], groupby: ["c"], sort: [{ field: "x", order: "descending" }] }, { filter: "datum.__r === 1" }]),             // area: right edge
      label,
    ];
  } else {
    transform = [{ filter: "isValid(datum.x) && isValid(datum.y)" }, { window: [{ op: "row_number", as: "__r" }], groupby: ["c"], sort: [{ field: "x", order: "descending" }] }, { filter: "datum.__r === 1" }, label];
  }
  layers.push({
    transform,
    mark: inside
      ? { type: "text", baseline: "middle", fontWeight: 600, ...(chart === "area" ? { align: "right", dx: -4 } : { align: "center" }) }
      : { type: "text", baseline: "middle", fontWeight: 600, align: "left", dx: 6 },
    encoding: {
      [dimCh]: dim,
      [meaCh]: { field: inside ? "__ym" : "y", type: "quantitative" },
      text: { field: "__label" },
      // `fill` has its own scale, so label text can differ from mark color without touching the color legend/scale.
      fill: { field: "c", type: "nominal", scale: { domain, range: range.map(inside ? textOn : (c) => (c === STORY_GRAY ? COLOR.body : readable(c))) }, legend: null },
    },
  });
  if (!inside) {
    const longest = Math.max(0, ...domain.map((d) => (d === null ? "(blank)" : String(d)).length));
    const c = spec.config as Record<string, Record<string, number>>;
    c.padding = { ...c.padding, right: (c.padding?.right ?? 12) + Math.min(160, 7 * longest) };  // room for end labels in exports (autosize fit)
  }
}

// WCAG relative luminance; picks label text that stays readable on its background.
const lum = (hex: string) => [16, 8, 0].map((s) => ((parseInt(hex.slice(1), 16) >> s) & 255) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i]!, 0);
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
const textOn = (bg: string) => (contrast(COLOR.ink, bg) >= contrast("#ffffff", bg) ? COLOR.ink : "#ffffff");
const readable = (c: string) => (contrast(c, COLOR.canvas) >= 4.5 ? c : COLOR.ink);
```

I checked the label transforms against the repo's own vega-lite/vega with `renderer: "none"` and `vega-interpreter` (AST mode, so CSP-safe):
- **Stacked bar.** Labels sit at the segment centers of the tallest bar, e.g. segment 20–200 gives label y 110 and segment 0–20 gives y 10. Text is white on the accent and ink on gray.
- **Line.** Labels land on each series' last point, with temporal `yearmonth` x.
- **Sort.** A first try with `sort: {field:"y", op:"sum"}` was **dropped** by VL in layered specs ("unioned domains only support … count, min, max"). That is why the sort is an explicit array. The explicit array compiles with no warning.

What story style does **not** change:
- `data`, the query, any `field`, `aggregate`, `stack` offset, or `values`. Only color, sort order, axis and grid config, and label layers change.
- The headline and subtitle text. Headline and subtitle are drawn outside the spec: the sheet's `<h2>` is left-aligned, and export sets `title.anchor: "start"` with `subtitle = methodLine` (the aggregation label). So "headline left-aligned, subtitle carries the aggregation label" already holds. Arthur never rewrites the author's headline into sentence case, because that is author content (§8). The default titles are already sentence case (`humanise`).

### 2.4 `buildSpec` (`lib/chart/render.ts`): one guarded call

```ts
  spec.config = vegaConfig({ ... });
  if (w.format.color && (...)) { /* existing override, unchanged */ }
  // Story style (PRD §7.9) runs last, on the finished spec. Off (or absent on sheets saved before it): the spec is returned untouched.
  const out = w.format.story === true ? storyStyle(spec, { chart: w.chart, format: w.format, split: !!w.color, values: data }) : spec;
  return { spec: out, values: data, unmatched };
```

Exports call `buildSpec`, so they get story style automatically. Toggling `story` or `focus` changes `format`, so `fingerprint()` marks earlier exports stale (§7.8) and `storyDrift()` marks pinned points drifted (§7.7). Both are correct.

### 2.5 `check.ts`: `checkChart` and `checkStory`

```ts
export interface Rendered { query: { spec: Record<string, unknown>; labels: ChartLabels }; values: Record<string, unknown>[] }

const FORM_WORDS = new Set("a an the and or of by for per each in over across to with vs versus sum total average avg mean median minimum maximum min max count distinct number rows row distribution quartiles binned range year quarter month week day chart graph plot breakdown comparison".split(" "));
const words = (s: string) => s.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** True when a headline is empty or only names what is plotted ("Revenue by region"), as every compiler default title does. */
export function namesOnly(title: string, fields: string[]): boolean {
  const known = new Set(fields.flatMap(words));
  const t = words(title);
  return t.length === 0 || t.every((x) => known.has(x) || FORM_WORDS.has(x));
}
const chartFields = (w: Worksheet) => [...new Set([w.x, w.y, w.color, ...w.detail].filter(Boolean).map((r) => r!.field))];

export function checkChart(w: Worksheet, r: Rendered): CheckResult {
  const out: Finding[] = [];
  const target = { kind: "worksheet", id: w.id } as const;
  const add = (rule: RuleId, message: string, fix: string) => out.push({ rule, severity: SEVERITY[rule], message, fix, target });
  const story = w.format.story === true;
  const split = FOCUSABLE.has(w.chart) && !!w.color;
  const categories = distinct(r.values, "x").length;
  const series = split ? distinct(r.values, "c").length : 0;
  const ordered = isOrdered(r.query.spec, r.values);
  const candidates = focusCandidates(w, r.values);
  const focusable = !FOCUSABLE.has(w.chart) ? 0 : split || w.chart === "bar" ? candidates.length : 1;
  const focused = story && (w.format.focus ?? []).some((f) => candidates.some((c) => same(c, f)));
  const sort = w.format.sort;
  const valueSorted = sort === "asc" || sort === "desc" || (story && sort === "none");
  const angled = layersOf(r.query.spec).some((l) => {
    const x = (l.encoding as Enc).x;
    return !!x && (x.type === "nominal" || x.type === "ordinal") && labelAngle(r.values.map((v) => String(v[x.field as string] ?? ""))) !== 0;
  });
  const typed = w.format.title?.trim();
  const fields = [...chartFields(w), ...(w.format.xTitle ? [] : [r.query.labels.xTitle]), ...(w.format.yTitle ? [] : [r.query.labels.yTitle]), r.query.labels.colorTitle ?? ""];
  const noun = { bar: "bars", stacked_bar: "segments", line: "lines", area: "areas", scatter: "points" }[w.chart as string] ?? "marks";

  if (!typed) add("title.takeaway", T.defaultTitle, T.titleFix);
  else if (namesOnly(typed, fields)) add("title.takeaway", T.namesOnly(chartFields(w)), T.titleFix);
  if (focusable > 1 && !focused) add("focus.none", T.focusNone(noun), story ? T.focusFix : T.focusFixOff);
  if (!story && series > LIMITS.colors) add("color.too_many", T.tooMany, T.tooManyFix);
  if (!story && w.chart !== "table") add("clutter.style_off", T.styleOff, T.styleOffFix);
  if ((w.chart === "bar" || w.chart === "stacked_bar") && !ordered && categories > LIMITS.unsortedBars && !valueSorted) add("sort.unsorted", T.unsorted, T.unsortedFix);
  if ((w.chart === "stacked_bar" || w.chart === "area") && series > LIMITS.stackedSegments) add("type.stacked_many", T.stacked(noun), T.stackedFix);
  if ((w.chart === "line" || w.chart === "area") && !ordered) add("type.order_implied", T.order, T.orderFix);
  if (angled) add("labels.angled", T.angled, T.angledFix);
  return result(out);
}

const f = (rule: RuleId, message: string, fix: string, target: Target): Finding => ({ rule, severity: SEVERITY[rule], message, fix, target });

export function checkStory(p: { brief: StoryBrief; story: StoryPoint[] }): CheckResult {
  const out: Finding[] = [];
  for (const k of ["audience", "action", "mainPoint"] as const)
    if (!p.brief[k].trim()) out.push({ rule: "brief.missing", severity: SEVERITY["brief.missing"], message: T.briefMissing[k], fix: T.briefFix[k], target: { kind: "brief", field: k } });
  const mp = p.brief.mainPoint.trim();
  const sentences = mp.split(/[.!?]+(?=\s|$)/).map((s) => s.trim()).filter(Boolean).length;
  if (mp && (sentences > LIMITS.briefSentences || mp.split(/\s+/).length > LIMITS.briefWords)) out.push(f("brief.long", T.long, T.longFix, { kind: "brief", field: "mainPoint" }));
  const pointFindings = p.story.filter(defaultHeadline).map((pt) => f("story.headlines", T.headline, T.headlineFix, { kind: "point", id: pt.id }));
  // (emitted in RULES order: story.headlines before story.length)
  out.push(...pointFindings);
  if (p.story.length === 0) out.push(f("story.length", T.empty, T.emptyFix, { kind: "story" }));
  else if (p.story.length > LIMITS.storyPoints) out.push(f("story.length", T.tooLong, T.tooLongFix, { kind: "story" }));
  return result(out);
}

/** Empty, the sheet's default (untyped) chart title, a "Sheet N"/"Untitled" placeholder, or only field names. */
function defaultHeadline(pt: StoryPoint): boolean {
  const h = pt.title.trim();
  if (!h || /^(sheet \d+|untitled( point| sheet)?)$/i.test(h)) return true;
  const snap = pt.snapshot;
  if (!snap) return false;
  const labels = (snap.result?.query as { labels?: Partial<ChartLabels> } | undefined)?.labels;
  if (!snap.worksheet.format.title && typeof labels?.title === "string" && labels.title.trim().toLowerCase() === h.toLowerCase()) return true;
  return namesOnly(h, [...chartFields(snap.worksheet), labels?.xTitle ?? "", labels?.yTitle ?? "", labels?.colorTitle ?? ""]);
}
```

Message templates (`T`). Each explains the principle in one or two sentences (§8 "teach while checking"). Each fix asks a question or names a control. None states anything about the data. The only interpolations are chart-type nouns, the worksheet's own **field names** (`namesOnly`), and `LIMITS` constants.

| rule | message | fix |
|---|---|---|
| title.takeaway (default) | "The headline is the default title, which only says what is plotted. A headline that states the takeaway tells the audience what to look for before they read the chart." | "Write the headline as the takeaway, in your own words: what should the audience know or do after seeing this chart?" |
| title.takeaway (names only) | `The headline only names fields (“region”, “revenue”). Naming what is plotted leaves the audience to work out the point on their own.` | same |
| focus.none | `Nothing is highlighted, so every one of the ${noun} competes for attention. Drawing the one that carries your point in a single accent color tells the audience where to look first.` | story on: "In Format → Focus, pick the value that carries your point. Story style draws it in the accent color and the rest in gray." / story off: "Turn on story style, then pick a focus value in Format → Focus." |
| color.too_many | "More than 5 colors are on this chart. Past a handful, readers stop matching colors to the legend and the chart turns into a rainbow." | "Turn on story style and pick a focus, or show fewer series with a filter." |
| clutter.style_off | "Story style is off, so gridlines, a legend and axis lines compete with the data. Every element that carries no information makes the point harder to see." | "Turn on story style in Format. Turning it off again restores the standard theme." |
| sort.unsorted | "More than 4 bars are in category order. Sorting by value lets the audience compare lengths without hunting." | "Set Sort to a value order in Format, or keep this order only if the order itself means something." |
| type.stacked_many | `More than 3 ${noun} are stacked. Only the bottom one starts from a shared baseline, so the others can't be compared by length.` | "Show fewer series, use side-by-side bars or separate charts, or pick a focus." |
| type.order_implied | "A line connects categories that have no natural order, which suggests a sequence that isn't there." | "Use a bar chart for unordered categories, or put a date or number on Columns." |
| labels.angled | "Category labels are long or many enough to be angled, and angled text is slow to read." | "Use fewer or shorter categories, swap to horizontal bars by putting the category on Rows, or show a table." |
| brief.missing (audience/action/mainPoint) | "The brief has no audience. A story is easier to shape when you know who it is for." / "…no action. Knowing what the audience should know or do decides what each chart needs to show." / "…no main point. Every chart and headline should serve one main point." | "Who is this for?" / "What do they need to know or do after reading?" / "Write your main point in one sentence: a complete sentence with a point of view and what's at stake." |
| brief.long | "The main point runs over 2 sentences or 40 words. A main point the audience can repeat back is short." | "Cut it to one sentence: what is the one thing to remember?" |
| story.headlines | "This point's headline is empty or is the chart's default title. Read in order, the headlines should tell the story on their own." | "Write a headline that states what this point adds to your main point." |
| story.length (0 / >10) | "The story has no points yet." / "The story has more than 10 points for one main point. Long stories bury the point." | "Add the charts that support your main point." / "Keep the points your main point needs and cut or merge the rest." |

The brief fixes are questions plus the PRD's own description of the form. They contain no example answers (§7.9 brief, §4).

## 3. Minimal UI hooks (no new screens)

- **`FormatPanel`** (`components/workspace/sheet/side-panels.tsx`). A "Story style" `Switch` goes at the top: `checked={f.story === true}` with help text "Gray with one accent, direct labels, no gridlines. Off restores the standard theme." When story style is on and `focusCandidates(w, chart.values)` is non-empty, a "Focus" row lists up to 30 candidates as toggle chips (blank shows "(blank)") and writes `format.focus`. When story style is on, the existing "Mark color" row is labelled "Accent color", since it supplies the accent. `ChartCanvas` already re-renders on `JSON.stringify(w.format)`.
- **Sheet aside.** Add a fourth tab, "Check". `CheckPanel` runs `useMemo(() => chart.query && chart.values ? checkChart(w, { query: chart.query, values: chart.values }) : null)` and shows the score, then each finding's message, fix and severity in plain words. Findings whose fix is a control ("Turn on story style") get a button that performs it.
- **`StoryView`** (`components/workspace/story-view.tsx`). Above the outline, a "Brief" card has three textareas with the questions above as labels and help text. Placeholders stay empty, and Arthur never pre-fills them (§6 step 1). Next to it, a "Story check" card shows `checkStory(project)`, plus each point's `checkChart` score taken from its snapshot result, which is already loaded in `PointChart`.

## 4. How this meets the PRD

- **§7.9 story brief.** `project.brief` has audience, action and main point. All three are author-written. The UI shows questions only.
- **§7.9 story style:**
  - Gray with an accent on focus values; no focus means one color, never a rainbow: `storyStyle` color branch.
  - Info-free gridlines, borders and domain lines are removed: `declutter`.
  - Direct labels replace the legend for up to 5 series on line, area and stacked bars: `directLabels`.
  - Unordered bars are sorted by value unless the author chose an order (`sort !== "none"` is respected): `sortBars`.
  - Data, query and numbers are never changed; off restores the standard theme: the identity tests below.
  - Headline left-aligned with the aggregation subtitle: already true in the sheet header and in exports.
- **§7.9 story check.** All 12 rule ids. Severities and weights 15, 8 and 3, floored at 0. `engineVersion` is pinned by a test.
- **§4, §8, §11 content gate.** Messages are fixed templates over chart nouns, field names and rule constants. The gate test asserts no data values, no other numerals and no claim words.
- **§9 pure library.** No React, DOM, network or model. Same input gives the same output, with no clock, randomness or locale. The app imports it today. The server and MCP (§7.10, out of scope) can import it unchanged, because the inputs are the schema types and plain rows.
- **§10.** The worksheet has a story flag and focus values. The project has a brief. The check result has engine version, score and findings (rule, severity, message, fix, target).
- **§11 gates.** Story style is on for every new worksheet (`newWorksheet`). Off restores the standard theme without changing data. The same worksheet and values give the same spec and score on browser and server, because both are pure functions of the same inputs.
- **§7.7 / §7.8.** Pinned points and old export fingerprints are untouched until the author changes the sheet.
- **C7.** No new dependency, and `MANIFEST_VERSION` stays 1.

Out of scope and not built: MCP (§7.10), classroom and human-only mode (§7.11), brand kit (§7.12), the headline read-through view and UI polish.

## 5. Verification (Vitest; `pnpm typecheck && pnpm test`)

**Failing-then-passing order.** Commit 1 adds only `lib/chart/story-identity.test.ts`. It writes `toMatchSnapshot()` of `buildSpec(...).spec` for every case in `render.test.ts` `cases` (8 chart types), each with `showLabels` on and off, plus horizontal bar, map and a color-split line. It runs on the **old** code and records the golden specs. Commit 2 adds the engine. The same test must still pass with `story` absent **and** with `story: false`.

`lib/story/style.test.ts`:
1. **Off-identity:** described above. `buildSpec` with `story: false` deep-equals `story` absent, byte-for-byte via `JSON.stringify`.
2. **Compiles under CSP:** every case with story on compiles with `vega-lite`, `vega.parse(..., { ast: true })` doesn't throw, and there is no `"url"`.
3. **No information-free lines:** in every compiled Vega axis `grid` is falsy, quantitative axes have `domain: false`, and `config.view.stroke` is null.
4. **Color:**
   - Split line with focus `["p"]` gives a color range of only `{accent, STORY_GRAY}`, and the scenegraph strokes for series p equal the accent.
   - With no focus, every mark is gray.
   - A single-series line uses the accent.
   - `format.color` becomes the accent.
   - No categorical palette color other than the accent appears in the styled spec JSON.
5. **Data untouched:** `built.values` with story on deep-equals story off. With `renderer: "none"`, the multiset of `(datum.x, datum.c, datum.y)` on layer-0 marks is equal on and off. Every layer-0 position encoding is equal on and off, ignoring `sort`.
6. **Sort:** unordered bars with sort `none` get an explicit order by total descending, with ties in first-seen order and blank last. `sort: "x_asc"`, numeric dims and temporal dims are left alone. No VL "Dropping sort" warning (spy on the VL logger).
7. **Direct labels:**
   - A line with 5 series gets `legend: null` and a text layer, and each label's scenegraph `(x, y)` equals its series' last point.
   - With 6 series the legend is kept and there is no text layer.
   - Stacked bar label y equals the segment center on the tallest bar (repro numbers in §2.3).
   - Text fill contrast is ≥ 4.5 against white for outside labels.
8. **Determinism:** two calls give equal JSON, and the input spec object is not mutated.

`lib/story/check.test.ts`:
9. **Fires and doesn't fire, per rule** (table-driven, 12 rules × at least 2 cases each, with boundaries):
   - title: absent, default-equal, "Revenue by region" fire; "West region drives most of the gap"-style author text doesn't.
   - focus: no focus fires, stale focus fires, matched focus with story on doesn't, a single-series line doesn't, a heatmap doesn't.
   - color: 6 series with story off fires; 5 series, or 6 with story on, doesn't.
   - style_off: story off fires; on doesn't, and a table never does.
   - sort: 5 unordered bars with sort `none` and story off fires; 4 bars, story on, `desc`, or a numeric dim doesn't.
   - stacked: 4 segments fires, 3 doesn't.
   - order_implied: a line on a VARCHAR dim fires; temporal or numeric doesn't.
   - angled: 13 labels or long labels fire; 6 short ones don't.
   - brief.missing: each field separately.
   - brief.long: 41 words fires, 40 doesn't; 3 sentences fires, 2 doesn't, and a decimal "3.5" doesn't split.
   - story.headlines: empty, "Sheet 2", untyped default title and names-only fire; a typed takeaway doesn't.
   - story.length: 0 and 11 fire; 1 and 10 don't.
10. **Score:** `(h, m, l) → expected`, including (1,1,1) → 74 and (7,0,0) → 0 (floor). `score === 100 − Σweights` for every fixture.
11. **Determinism:** the same input gives `toStrictEqual` output. A `structuredClone` of the input gives the same result. Reversed `values` order gives the same findings for the chart check.
12. **Versioning:** a snapshot of `{ ENGINE_VERSION, RULES, WEIGHT, LIMITS }`. Changing a rule or weight without a version bump fails review.

`lib/story/gate.test.ts` (§11 release gate). Run every fixture from item 9 with distinctive data: measures like 98765.4321 and 31337, and categories like "Zebra Co". For every finding's `message + fix`, assert:
- none of the row values appear, in raw, rounded or `en-US` locale form, except category and field names;
- every numeral is in `Object.values(LIMITS)`;
- every quoted span is a field or category name;
- there is no match for `/\b(highest|lowest|largest|smallest|most|least|increas\w*|decreas\w*|grew|growth|declin\w*|rose|fell|drop\w*|trend\w*|significan\w*|caus\w*|because)\b/i`.

`lib/story/purity.test.ts` (§9): read `lib/story/*.ts` (not tests) and assert:
- the only imports are `./*`, `@/lib/model/schema`, `@/lib/design/tokens`, and `import type` from `@/lib/query/chart`;
- there are no matches for `window|document|fetch|Date.now|Math.random|localeCompare|toLocale|"use client"`.

`lib/model/story.test.ts` (extend):
13. **Old manifest:** a v1 project JSON with no `brief`, `story` or `focus` parses. `brief` defaults to empty strings. `format.story` is `undefined`, and `storyOn` is false. Re-serializing the worksheet adds no keys. `fingerprint(project, w)` equals the golden value computed by the pre-change code. `storyDrift` on an old snapshot is `{ sheet: false, data: false }`.
14. **`newWorksheet`:** `newWorksheet({...}).format.story === true`, including when the caller passes a `format` without `story`. An explicit `story: false` is kept.

## 6. Risks

- **Old sheets stay standard.** This is deliberate (§7.7, §7.8). The cost is that an author who never opens the check never sees story style on old sheets. The `clutter.style_off` medium finding and its one-click fix mitigate it.
- **Gray context marks (#a1a1a1) are below 3:1 against white.** That is intentional de-emphasis in the method. Exact values stay available through tooltips and the Numbers table (D12). Label text uses body or ink, or white/ink picked by contrast.
- **Direct labels can collide** when series end at similar values, and thin stacked segments crowd their labels. There is no collision avoidance in v1. Lines over 5 series keep the legend, and P1 can add Vega's `label` transform.
- **The `title.takeaway` heuristic** (tokens ⊂ field words ∪ form words) misses synonyms such as "Sales by area" on revenue/region. That is a missed nudge, never a wrong claim. It catches every compiler default title by construction.
- **Explicit sort arrays put category names in the spec.** They are already in the data. Order follows totals, so a data change reorders bars, which is the intent.
- **Focus values are stored raw.** After a relink that renames a category, the focus goes stale and `focus.none` tells the author. Values are compared by `String()` so the browser and server cell types agree (`normalizeValue`).
- **Score severities are my reading of §7.9's high/medium/low definitions.** They are versioned in `RULES` (`ENGINE_VERSION` 1.0.0), so a later recalibration is a version bump, not silent drift.
