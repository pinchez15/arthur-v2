// Every chart type compiles to a valid Vega spec with the theme, and the geo join reports unmatched names.
import { describe, expect, it } from "vitest";
import * as vega from "vega";
import { compile } from "vega-lite";
import { compileChart } from "@/lib/query/chart";
import type { Column, Worksheet } from "@/lib/model/schema";
import { buildSpec } from "./render";
import { joinGeo } from "./geo";

const cols: Column[] = [
  { name: "species", type: "VARCHAR" },
  { name: "island", type: "VARCHAR" },
  { name: "mass", type: "DOUBLE" },
  { name: "flipper", type: "DOUBLE" },
  { name: "day", type: "DATE" },
];
const ref = (field: string, agg: "none" | "avg" | "sum" = "none") => ({ field, agg, timeUnit: "none" as const });
const ws = (o: Partial<Worksheet>): Worksheet => ({ id: "w", name: "s", datasetId: "d", chart: "bar", detail: [], filters: [], format: { sort: "none", numberFormat: "auto", palette: "categorical", showLabels: true, nulls: "show" }, createdAt: 0, updatedAt: 0, ...o });

const cases: Partial<Worksheet>[] = [
  { chart: "bar", x: ref("species"), y: ref("mass", "avg") },
  { chart: "stacked_bar", x: ref("species"), y: ref("mass", "sum"), color: ref("island") },
  { chart: "line", x: { field: "day", agg: "none", timeUnit: "month" }, y: ref("mass", "sum") },
  { chart: "area", x: { field: "day", agg: "none", timeUnit: "month" }, y: ref("mass", "sum") },
  { chart: "scatter", x: ref("flipper"), y: ref("mass"), color: ref("species") },
  { chart: "histogram", x: ref("mass") },
  { chart: "boxplot", x: ref("species"), y: ref("mass") },
  { chart: "heatmap", x: ref("species"), y: ref("island") },
];

describe("vega specs", () => {
  for (const c of cases)
    it(`${c.chart} compiles and parses under ast mode`, async () => {
      const w = ws(c);
      const q = compileChart({ worksheet: w, datasetSql: "SELECT 1", columns: cols, calcFields: [] });
      const built = await buildSpec(q, w, []);
      const vg = compile(built.spec as never).spec;
      expect(() => vega.parse(vg, undefined, { ast: true })).not.toThrow();
      expect(JSON.stringify(vg)).not.toMatch(/"url"/);
    });
});

it("table charts describe columns for the HTML table renderer", () => {
  const q = compileChart({ worksheet: ws({ chart: "table", x: ref("species"), y: ref("mass", "avg") }), datasetSql: "SELECT 1", columns: cols, calcFields: [] });
  expect(q.spec.columns).toEqual([
    { key: "f0", numeric: false, title: "species" },
    { key: "f1", numeric: true, title: "Average mass" },
  ]);
});

describe("geo join", () => {
  it("matches names and state codes, lists the rest", () => {
    const features = [{ type: "Feature" as const, properties: { name: "Texas" }, geometry: null }, { type: "Feature" as const, properties: { name: "Ohio" }, geometry: null }];
    const j = joinGeo("us_states", features, [{ x: "TX", c: 3 }, { x: "ohio", c: 1 }, { x: "Atlantis", c: 9 }]);
    expect(j.features.map((f) => f.properties.c)).toEqual([3, 1]);
    expect(j.unmatched).toEqual(["Atlantis"]);
  });
});
