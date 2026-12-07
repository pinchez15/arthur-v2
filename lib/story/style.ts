// Story style (PRD §7.9): the design rules applied to a finished Vega-Lite spec at render time.
// Gray context with one accent on the author's focus, one color when there is no focus, no gridlines
// or info-free axis lines, direct labels in place of the legend, value-sorted bars unless the author
// chose an order. Pure: returns a new spec; never reads or changes the data, the query or any number.
import { CHART, COLOR } from "@/lib/design/tokens";
import type { Worksheet } from "@/lib/model/schema";
import { FONT } from "@/lib/chart/theme";
import { firstSeen, isCategory, liveFocus, toNumber, type Row } from "./values";

/** Context marks: present but quiet. */
export const CONTEXT = CHART.axis;
/** At most this many series get direct labels; the same limit as the check's color rule. */
export const MAX_DIRECT_LABELS = 5;

type Spec = Record<string, unknown>;
type Enc = Record<string, Record<string, unknown> | undefined>;
type Layer = { mark?: unknown; encoding?: Enc; transform?: unknown[] };

const SPLIT_CHARTS = new Set(["bar", "stacked_bar", "line", "area", "scatter"]);
const LABELLED = new Set(["bar", "stacked_bar", "line", "area"]);

// ---------- contrast (WCAG relative luminance) ----------

const lum = (hex: string) =>
  [16, 8, 0]
    .map((s) => ((parseInt(hex.slice(1), 16) >> s) & 255) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i]!, 0);
export const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};
/** Ink or white, whichever reads better on a filled mark. */
const textOn = (fill: string) => (contrast(COLOR.ink, fill) >= contrast("#ffffff", fill) ? COLOR.ink : "#ffffff");
/** Label text beside a mark, on the canvas: its own color if it passes AA for large text, else body gray. */
const besideText = (c: string) => (contrast(c, COLOR.canvas) >= 3 ? c : COLOR.body);
/** End labels are large text (14 px bold), so 3:1 is the AA bar. */
const END_LABEL = { fontSize: 14, fontWeight: 600 };

/** Distinct grays for more series than labels can name, darkest first. Never the categorical palette. */
export function grayRamp(n: number): string[] {
  const [a, b] = [0x4d, 0xd6];
  return Array.from({ length: n }, (_, i) => {
    const v = Math.round(n === 1 ? a : a + ((b - a) * i) / (n - 1)).toString(16).padStart(2, "0");
    return `#${v}${v}${v}`;
  });
}

export interface StyleOptions {
  /** The accent for focus marks. Defaults to the sheet's chosen color, else the first categorical color. */
  accent?: string;
}

export function applyStoryStyle(input: Spec, w: Worksheet, values: Row[], opts: StyleOptions = {}): Spec {
  const spec = structuredClone(input);
  const accent = opts.accent ?? w.format.color ?? CHART.categorical[0]!;
  const config = (spec.config ?? {}) as Record<string, Record<string, unknown>>;
  spec.config = config;

  // Declutter: no gridlines, no domain or ticks on measure axes, no view border.
  config.axis = { ...config.axis, grid: false };
  config.axisQuantitative = { ...config.axisQuantitative, domain: false, ticks: false };
  config.view = { ...config.view, stroke: null };

  // Heatmaps, histograms, box plots, maps and tables carry meaning in their own color or shape.
  if (!SPLIT_CHARTS.has(w.chart)) return spec;

  const split = !!w.color && values.some((v) => v.c !== undefined);
  const layers = dataLayers(spec);

  if (split) {
    const series = firstSeen(values, "c");
    const focus = liveFocus(w.format.focus, series);
    const few = series.length <= MAX_DIRECT_LABELS;
    // Focus: accent on the focus, gray for the rest. No focus: one color only where direct labels name every
    // series; otherwise (scatter, or more than five) distinct grays with the legend, so no key ever shows two
    // series in the same color. The check flags too many colors.
    const canLabel = LABELLED.has(w.chart);
    const range = focus.size ? series.map((s) => (focus.has(String(s)) ? accent : CONTEXT)) : few && canLabel ? series.map(() => accent) : grayRamp(series.length);
    const named = few ? series : series.filter((s) => focus.has(String(s)));
    const labelled = canLabel && named.length > 0;
    for (const l of layers) {
      if (!l.encoding?.color) continue;
      // Labels name the series: no legend. A focus with no labels (scatter): the legend lists only the focus, so
      // the chart still says what the accent is and no two entries share a color. Otherwise the full legend.
      const focusOnly = series.filter((s) => focus.has(String(s)));
      const legend = labelled ? { legend: null } : focus.size ? { legend: { ...((l.encoding.color.legend as object) ?? {}), values: focusOnly, title: null } } : {};
      l.encoding.color = { ...l.encoding.color, scale: { domain: series, range }, ...legend };
      if (w.chart === "stacked_bar" || w.chart === "area" || w.chart === "bar") {
        // One color across a stack needs a hairline between segments; grouped bars sit side by side.
        l.mark = { ...(typeof l.mark === "string" ? { type: l.mark } : (l.mark as object)), stroke: COLOR.canvas, strokeWidth: 1 };
        if (w.chart !== "bar") l.encoding.order = { field: "c", sort: "ascending" };
      }
      if (w.chart === "bar") {
        const horizontal = l.encoding.x?.type === "quantitative";
        l.encoding[horizontal ? "yOffset" : "xOffset"] = { field: "c", type: "nominal", sort: series };
      }
    }
    if (labelled) directLabels(spec, w, series, range, named);
  } else if (w.chart === "bar" || w.chart === "stacked_bar") {
    const categories = firstSeen(values, "x");
    const focus = liveFocus(w.format.focus, categories);
    if (focus.size) {
      // Color by category through a fixed scale: no expressions, so values never reach the Vega parser as code.
      for (const l of layers) if (l.encoding) l.encoding.color = { field: "x", type: "nominal", scale: { domain: categories, range: categories.map((c) => (focus.has(String(c)) ? accent : CONTEXT)) }, legend: null };
    }
  }

  // Unordered category bars: sort by value unless the author chose an order. The order is written out as an
  // explicit list (totals, largest first, ties in first-seen order) so every layer, label layers included,
  // asks the shared scale for the same order; Vega-Lite drops a field sort that spans layers.
  if ((w.chart === "bar" || w.chart === "stacked_bar") && w.format.sort === "none" && isCategory(values, "x")) {
    const order = byTotal(values);
    for (const enc of allEncodings(spec)) {
      for (const ch of ["x", "y"] as const) {
        const e = enc[ch];
        if (e && e.field === "x" && e.type !== "quantitative" && e.type !== "temporal") e.sort = order;
      }
    }
  }

  if (!split) {
    for (const m of ["bar", "line", "area", "point"]) config[m] = { ...config[m], [m === "line" ? "stroke" : "fill"]: accent };
  }
  return spec;
}

/** Categories by their summed measure, largest first; ties keep first-seen order. Reads the rows, never changes them. */
export function byTotal(values: Row[]): unknown[] {
  const cats = firstSeen(values, "x");
  const total = new Map<unknown, number>(cats.map((c) => [c, 0]));
  for (const v of values) total.set(v.x, (total.get(v.x) ?? 0) + toNumber(v.y));
  return cats.map((c, i) => ({ c, i, t: total.get(c) ?? 0 })).sort((a, b) => b.t - a.t || a.i - b.i).map((x) => x.c);
}

/** Layers that draw the data; text layers (value labels) are left alone. */
function dataLayers(spec: Spec): Layer[] {
  const all = (spec.layer as Layer[] | undefined) ?? [spec as Layer];
  return all.filter((l) => {
    const m = l.mark as string | { type?: string } | undefined;
    return (typeof m === "string" ? m : m?.type) !== "text";
  });
}

const allEncodings = (spec: Spec): Enc[] => ((spec.layer as Layer[] | undefined) ?? [spec as Layer]).map((l) => l.encoding).filter((e): e is Enc => !!e);

/**
 * Names each series on the chart itself (PRD §7.9): at the end of each line, inside each segment of the
 * largest stack, at the right edge of each area band, and along each bar of the largest group.
 * Only `named` series get a label: all of them when few, else the focus.
 */
function directLabels(spec: Spec, w: Worksheet, series: unknown[], range: string[], named: unknown[]) {
  if (!spec.layer) {
    spec.layer = [{ mark: spec.mark, encoding: spec.encoding }];
    delete spec.mark;
    delete spec.encoding;
  }
  const layers = spec.layer as Layer[];
  const enc = layers[0]!.encoding!;
  const dimCh = (["x", "y"] as const).find((k) => enc[k]?.field === "x");
  const meaCh = (["x", "y"] as const).find((k) => enc[k]?.field === "y" && enc[k]?.type === "quantitative");
  if (!dimCh || !meaCh) return;
  const { title: _t, axis: _a, ...dim } = enc[dimCh]!;
  const name = { calculate: "datum.c === null ? '(blank)' : '' + datum.c", as: "__label" };
  const keep = { filter: { field: "c", oneOf: named } };
  const fill = (pick: (c: string) => string) => ({ field: "c", type: "nominal", scale: { domain: series, range: range.map(pick) }, legend: null });
  const font = { font: FONT, baseline: "middle" };
  const largest = [{ joinaggregate: [{ op: "sum", field: "y", as: "__t" }], groupby: ["x"] }, { joinaggregate: [{ op: "max", field: "__t", as: "__tmax" }] }, { filter: "datum.__t === datum.__tmax" }];
  let label: Layer;
  if (w.chart === "line") {
    label = {
      transform: [{ filter: "isValid(datum.x) && isValid(datum.y)" }, { window: [{ op: "row_number", as: "__r" }], groupby: ["c"], sort: [{ field: "x", order: "descending" }] }, { filter: "datum.__r === 1" }, keep, name],
      mark: { type: "text", align: "left", dx: 6, ...font, ...END_LABEL },
      encoding: { [dimCh]: dim, [meaCh]: { field: "y", type: "quantitative" }, text: { field: "__label" }, fill: fill(besideText) },
    };
  } else if (w.chart === "bar") {
    // Grouped bars: name each bar of the largest group, along the bar.
    const vertical = dimCh === "x";
    label = {
      transform: [{ filter: "isValid(datum.y)" }, ...largest, keep, { calculate: "datum.y / 2", as: "__ym" }, name],
      mark: { type: "text", align: "center", angle: vertical ? 270 : 0, ...font, fontWeight: 600 },
      encoding: { [dimCh]: dim, [vertical ? "xOffset" : "yOffset"]: { field: "c", type: "nominal", sort: series }, [meaCh]: { field: "__ym", type: "quantitative" }, text: { field: "__label" }, fill: fill(textOn) },
    };
  } else {
    // Stacks and areas: each label sits in the middle of its own band, stacked in the same order as the marks.
    label = {
      transform: [
        { filter: "isValid(datum.y)" },
        { stack: "y", groupby: ["x"], sort: [{ field: "c", order: "ascending" }], as: ["__y0", "__y1"] },
        { calculate: "(datum.__y0 + datum.__y1) / 2", as: "__ym" },
        ...(w.chart === "stacked_bar" ? largest : [{ window: [{ op: "row_number", as: "__r" }], groupby: ["c"], sort: [{ field: "x", order: "descending" }] }, { filter: "datum.__r === 1" }]),
        keep,
        name,
      ],
      mark: { type: "text", ...(w.chart === "area" ? { align: "right", dx: -6 } : { align: "center" }), ...font, fontWeight: 600 },
      encoding: { [dimCh]: dim, [meaCh]: { field: "__ym", type: "quantitative" }, text: { field: "__label" }, fill: fill(textOn) },
    };
  }
  layers.push(label);
}
