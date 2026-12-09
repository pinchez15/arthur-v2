"use client";
// Vega rendering under a strict CSP: specs are compiled to Vega, parsed with { ast: true } and
// evaluated by the expression interpreter (no `new Function`), with a loader that refuses every URL.
import * as vega from "vega";
import { compile } from "vega-lite";
import { expressionInterpreter } from "vega-interpreter";
import { Handler } from "vega-tooltip";
import type { ChartQuery } from "@/lib/query/chart";
import type { Worksheet } from "@/lib/model/schema";
import { d3Format } from "@/lib/query/chart";
import { vegaConfig } from "./theme";
import { joinGeo, loadGeo } from "./geo";
import { applyStoryStyle } from "@/lib/story/style";
import { labelsAngled } from "@/lib/story/values";

const refusingLoader = {
  ...vega.loader(),
  load: () => Promise.reject(new Error("Truefield charts never load external data")),
  sanitize: () => Promise.reject(new Error("Truefield charts never load external data")),
  http: () => Promise.reject(new Error("blocked")),
  file: () => Promise.reject(new Error("blocked")),
} as unknown as vega.Loader;

export interface Built {
  spec: Record<string, unknown>;
  values: Record<string, unknown>[];
  unmatched: string[];
}

/**
 * The engine prints dates and timestamps as UTC wall time ("2026-01-01", "2026-01-01 03:04:05").
 * JavaScript reads the first as UTC and the second as local time, so each temporal field becomes an
 * exact UTC instant here; the spec's UTC time units then show that same date on every clock.
 */
export function utcInstants(spec: Record<string, unknown>, rows: Record<string, unknown>[]): void {
  const fields = new Set<string>();
  const visit = (s: Record<string, unknown>) => {
    for (const e of Object.values((s.encoding as Record<string, { type?: string; field?: string }> | undefined) ?? {})) if (e?.type === "temporal" && e.field) fields.add(e.field);
    for (const l of (s.layer as Record<string, unknown>[] | undefined) ?? []) visit(l);
  };
  visit(spec);
  if (!fields.size) return;
  for (const r of rows) for (const f of fields) r[f] = toUtcMs(r[f]);
}

export function toUtcMs(v: unknown): unknown {
  if (typeof v !== "string") return v;
  const m = /^(\d{4,})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/.exec(v.trim());
  if (!m) return v;
  const [, y, mo, d, h = "0", mi = "0", sec = "0", frac = "", zone] = m;
  let ms = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(sec), frac ? Math.round(Number(frac) * 1000) : 0);
  if (zone && zone !== "Z") {
    const z = /([+-])(\d{2}):?(\d{2})?/.exec(zone)!;
    ms -= (z[1] === "-" ? -1 : 1) * (Number(z[2]) * 60 + Number(z[3] ?? 0)) * 60_000;
  }
  // Years before 100 need setUTCFullYear; Date.UTC maps 0-99 onto 1900-1999.
  if (Number(y) < 100) {
    const dt = new Date(ms);
    dt.setUTCFullYear(Number(y));
    ms = dt.getTime();
  }
  return ms;
}

/** Final Vega-Lite spec + data for a compiled worksheet. */
export async function buildSpec(q: ChartQuery, w: Worksheet, values: Record<string, unknown>[], opts: { width?: number; height?: number; forExport?: boolean; textScale?: number; transparent?: boolean } = {}): Promise<Built> {
  const spec: Record<string, unknown> = structuredClone(q.spec);
  const fmt = d3Format(w.format.numberFormat);
  // Vega tags every row it renders with a Symbol key. Rows can belong to the project (a story point's
  // pinned values), which must stay plain data to save, so Vega gets its own copies.
  let data = values.map((v) => ({ ...v }));
  utcInstants(spec, data);
  let unmatched: string[] = [];
  if (w.chart === "map") {
    const geo = w.geo ?? "us_states";
    const j = joinGeo(geo, await loadGeo(geo), values as { x: unknown; c: unknown }[]);
    data = j.features as unknown as Record<string, unknown>[];
    unmatched = j.unmatched;
    // Regions with no data are drawn neutral, never as zero.
    delete spec.mark;
    spec.layer = [
      { mark: { type: "geoshape", fill: "#efefef", stroke: "#ffffff", strokeWidth: 0.5 }, encoding: { tooltip: [{ field: "properties.name", type: "nominal", title: q.labels.xTitle }] } },
      {
        transform: [{ filter: "datum.properties.matched && datum.properties.c != null" }],
        mark: { type: "geoshape", stroke: "#ffffff", strokeWidth: 0.5 },
        encoding: {
          color: { field: "properties.c", type: "quantitative", title: q.labels.colorTitle, ...(fmt ? { legend: { format: fmt } } : {}) },
          tooltip: [
            { field: "properties.name", type: "nominal", title: q.labels.xTitle },
            { field: "properties.c", type: "quantitative", title: q.labels.colorTitle, format: fmt ?? ",.4~g" },
          ],
        },
      },
    ];
  }
  if (fmt) applyFormat(spec, fmt);
  angleLabels(spec, data);
  if (w.format.showLabels) addLabels(spec, w, fmt);
  if (opts.width) spec.width = opts.width;
  if (opts.height) spec.height = opts.height;
  if (opts.forExport) spec.autosize = { type: "fit", contains: "padding" };
  if (opts.forExport && opts.height) spaceTicks(spec, opts.height, opts.textScale ?? 1);
  spec.config = vegaConfig({ palette: w.format.palette, forExport: opts.forExport, textScale: opts.textScale, transparent: opts.transparent });
  if (w.format.color && (w.chart === "bar" || w.chart === "line" || w.chart === "area" || w.chart === "histogram" || w.chart === "scatter")) {
    const c = spec.config as Record<string, Record<string, unknown>>;
    c.bar!.fill = w.format.color;
    c.line!.stroke = w.format.color;
    c.area!.fill = w.format.color;
    c.point!.fill = w.format.color;
  }
  // Story style is the last step and only rewrites presentation; with it off the spec is unchanged (PRD §7.9).
  if (w.format.story === true) return { spec: applyStoryStyle(spec, w, data), values: data, unmatched };
  return { spec, values: data, unmatched };
}

/** Exports are drawn large: left to Vega, a slide-height axis gets a label every ~40 px (28 at 1600×900).
 *  Aim for one label per ~60 px of text-scaled space instead, so the axis reads as a scale, not a ruler. */
function spaceTicks(spec: Record<string, unknown>, height: number, t: number) {
  const count = Math.max(3, Math.round(height / (60 * t)));
  const visit = (enc: Record<string, Record<string, unknown>> | undefined) => {
    const y = enc?.y;
    if (!y || y.type !== "quantitative") return;
    y.axis = { tickCount: count, ...((y.axis as object) ?? {}) };
  };
  visit(spec.encoding as never);
  for (const l of (spec.layer as Record<string, unknown>[] | undefined) ?? []) visit(l.encoding as never);
}

/** Horizontal category labels when they fit; angled only when there are many or long ones. */
function angleLabels(spec: Record<string, unknown>, values: Record<string, unknown>[]) {
  const visit = (enc: Record<string, Record<string, unknown>> | undefined) => {
    const x = enc?.x;
    if (!x || (x.type !== "nominal" && x.type !== "ordinal")) return;
    const angle = labelsAngled(values, x.field as string) ? -40 : 0;
    x.axis = { labelAngle: angle, ...(angle ? { labelAlign: "right" } : {}), ...((x.axis as object) ?? {}) };
  };
  visit(spec.encoding as never);
  for (const l of (spec.layer as Record<string, unknown>[] | undefined) ?? []) visit(l.encoding as never);
}

function applyFormat(spec: Record<string, unknown>, fmt: string) {
  const enc = (spec.encoding ?? {}) as Record<string, Record<string, unknown>>;
  for (const ch of ["x", "y"] as const) {
    const e = enc[ch];
    if (e && e.type === "quantitative") e.axis = { ...((e.axis as object) ?? {}), format: fmt };
  }
}

function addLabels(spec: Record<string, unknown>, w: Worksheet, fmt?: string) {
  if (!(w.chart === "bar" || w.chart === "line") || spec.layer) return;
  const enc = spec.encoding as Record<string, Record<string, unknown>> | undefined;
  if (!enc) return;
  const horizontal = enc.x?.type === "quantitative";
  const measure = horizontal ? "x" : "y";
  const mark = spec.mark;
  delete spec.mark;
  const encoding = spec.encoding;
  delete spec.encoding;
  spec.layer = [
    { mark, encoding },
    {
      mark: { type: "text", ...(horizontal ? { align: "left", dx: 4 } : { baseline: "bottom", dy: -4 }), color: "#171717" },
      encoding: { ...(encoding as object), text: { field: enc[measure]!.field, type: "quantitative", format: fmt ?? ",.4~g" }, color: undefined },
    },
  ];
}

export async function renderChart(el: HTMLElement, built: Built, opts: { renderer?: "svg" | "canvas"; tooltip?: boolean } = {}) {
  const vgSpec = compile(built.spec as never).spec;
  const runtime = vega.parse(vgSpec, undefined, { ast: true });
  const view = new vega.View(runtime, {
    renderer: opts.renderer ?? "svg",
    container: el,
    hover: true,
    loader: refusingLoader,
    expr: expressionInterpreter,
    logLevel: vega.Warn,
  } as vega.ViewOptions & { expr: unknown });
  if (opts.tooltip !== false) view.tooltip(new Handler({ theme: "light", offsetX: 12, offsetY: 12 }).call);
  view.data("table", built.values);
  await view.runAsync();
  return view;
}

/** Off-screen render for export (PNG/SVG), independent of what's on screen. */
export async function exportChart(built: Built, format: "png" | "svg", scale = 2): Promise<Blob> {
  const vgSpec = compile(built.spec as never).spec;
  const runtime = vega.parse(vgSpec, undefined, { ast: true });
  const view = new vega.View(runtime, { renderer: "none", loader: refusingLoader, expr: expressionInterpreter } as vega.ViewOptions & { expr: unknown });
  view.data("table", built.values);
  await view.runAsync();
  try {
    if (format === "svg") return new Blob([await view.toSVG()], { type: "image/svg+xml" });
    const url = await view.toImageURL("png", scale);
    return await (await fetch(url)).blob();
  } finally {
    view.finalize();
  }
}
