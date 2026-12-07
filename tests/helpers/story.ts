// Shared worksheets and result rows for the story engine tests (lib/story/*.test.ts).
// Category names and numbers are deliberately distinctive so tests can assert they never leak into messages.
import type { Column, Worksheet } from "@/lib/model/schema";

export const cols: Column[] = [
  { name: "species", type: "VARCHAR" },
  { name: "island", type: "VARCHAR" },
  { name: "mass", type: "DOUBLE" },
  { name: "flipper", type: "DOUBLE" },
  { name: "day", type: "DATE" },
];

export const ref = (field: string, agg: "none" | "avg" | "sum" = "none") => ({ field, agg, timeUnit: "none" as const });

export type WsInput = Omit<Partial<Worksheet>, "format"> & { format?: Partial<Worksheet["format"]> };

export const ws = (o: WsInput): Worksheet => ({
  id: "w",
  name: "s",
  datasetId: "d",
  chart: "bar",
  detail: [],
  filters: [],
  createdAt: 0,
  updatedAt: 0,
  ...o,
  format: { sort: "none", numberFormat: "auto", palette: "categorical", showLabels: false, nulls: "show", ...o.format },
});

export const BARS = [
  { x: "Zanzibarite", y: 4123.5 },
  { x: "Quokkalith", y: 3871.25 },
  { x: "Marmoset Isle", y: 5097.75 },
  { x: "Plinthwick", y: 2984.5 },
  { x: "Ferngully", y: 3302.125 },
  { x: "Oxbridgeport", y: 4410.875 },
];

const months = ["2024-01-01", "2024-02-01", "2024-03-01", "2024-04-01"];
export const lineRows = (series: string[]) => series.flatMap((c, i) => months.map((x, j) => ({ x, c, y: 1000 + i * 137.5 + j * 11.25 })));
export const stackRows = (series: string[]) => ["Zanzibarite", "Quokkalith"].flatMap((x) => series.map((c, i) => ({ x, c, y: 700 + i * 13.5 })));

export const CASES: Record<string, { w: WsInput; values: Record<string, unknown>[] }> = {
  bar: { w: { chart: "bar", x: ref("species"), y: ref("mass", "avg") }, values: BARS },
  barLabels: { w: { chart: "bar", x: ref("species"), y: ref("mass", "avg"), format: { showLabels: true } }, values: BARS },
  barHorizontal: { w: { chart: "bar", y: ref("species"), x: ref("mass", "avg") }, values: BARS },
  stacked: { w: { chart: "stacked_bar", x: ref("species"), y: ref("mass", "sum"), color: ref("island") }, values: stackRows(["Biscoe", "Dream", "Torgersen"]) },
  line: { w: { chart: "line", x: { field: "day", agg: "none", timeUnit: "month" }, y: ref("mass", "sum") }, values: lineRows(["one"]).map(({ c: _c, ...r }) => r) },
  lineSplit: { w: { chart: "line", x: { field: "day", agg: "none", timeUnit: "month" }, y: ref("mass", "sum"), color: ref("island") }, values: lineRows(["Biscoe", "Dream", "Torgersen"]) },
  area: { w: { chart: "area", x: { field: "day", agg: "none", timeUnit: "month" }, y: ref("mass", "sum"), color: ref("island") }, values: lineRows(["Biscoe", "Dream"]) },
  scatter: { w: { chart: "scatter", x: ref("flipper"), y: ref("mass"), color: ref("species") }, values: [{ x: 181.5, y: 3750.25, c: "Zanzibarite" }, { x: 195.25, y: 4400.5, c: "Quokkalith" }] },
  histogram: { w: { chart: "histogram", x: ref("mass") }, values: [{ x: 2700, x2: 3000, y: 12 }, { x: 3000, x2: 3300, y: 31 }] },
  boxplot: { w: { chart: "boxplot", x: ref("species"), y: ref("mass") }, values: [{ kind: "box", x: "Zanzibarite", lo: 2850, q1: 3300, med: 3700, q3: 4000, hi: 4775, n: 151, y: null, nout: 0, nb: 1 }] },
  heatmap: { w: { chart: "heatmap", x: ref("species"), y: ref("island") }, values: [{ x: "Zanzibarite", y: "Biscoe", c: 44 }] },
};
