import { it } from "vitest";
import fs from "node:fs";
import * as vega from "vega";
import { compile } from "vega-lite";
import { compileChart } from "@/lib/query/chart";
import { buildSpec } from "@/lib/chart/render";
import { BARS, cols, lineRows, ref, stackRows, ws } from "@/tests/helpers/story";
it.skipIf(!process.env.SHOTS)("render shots", async () => {
  const cases = {
    bar: { w: { chart: "bar" as const, x: ref("species"), y: ref("mass", "avg") }, values: BARS, focus: ["Marmoset Isle"], title: "Marmoset Isle penguins are the heaviest by a wide margin" },
    stacked: { w: { chart: "stacked_bar" as const, x: ref("species"), y: ref("mass", "sum"), color: ref("island") }, values: [...stackRows(["Biscoe", "Dream", "Torgersen"]), { x: "Marmoset Isle", c: "Biscoe", y: 300 }, { x: "Marmoset Isle", c: "Dream", y: 1900 }, { x: "Marmoset Isle", c: "Torgersen", y: 400 }], focus: ["Dream"], title: "Dream makes up most of the Marmoset Isle total" },
    grouped: { w: { chart: "bar" as const, x: ref("species"), y: ref("mass", "avg"), color: ref("island") }, values: stackRows(["Biscoe", "Dream", "Torgersen"]), focus: ["Dream"], title: "Dream is level with the other islands" },
    area: { w: { chart: "area" as const, x: { field: "day", agg: "none" as const, timeUnit: "month" as const }, y: ref("mass", "sum"), color: ref("island") }, values: lineRows(["Biscoe", "Dream", "Torgersen"]), focus: [] as string[], title: "Total mass holds steady across colonies" },
    scatter: { w: { chart: "scatter" as const, x: ref("flipper"), y: ref("mass"), color: ref("species") }, values: Array.from({ length: 60 }, (_, i) => ({ x: 170 + (i * 7) % 50, y: 3000 + ((i * 131) % 2200) + (i % 3 === 0 ? 900 : 0), c: ["Adelie", "Gentoo", "Chinstrap"][i % 3] })), focus: ["Adelie"], title: "Adelie penguins are heavier at every flipper length" },
    line: { w: { chart: "line" as const, x: { field: "day", agg: "none" as const, timeUnit: "month" as const }, y: ref("mass", "sum"), color: ref("island") }, values: lineRows(["Biscoe", "Dream", "Torgersen", "Cuverville"]), focus: ["Dream"], title: "Dream is the only colony gaining mass" },
  };
  for (const [name, c] of Object.entries(cases)) for (const story of [false, true]) {
    const w = ws({ ...c.w, format: story ? { story, focus: c.focus, title: c.title } : {} });
    const q = compileChart({ worksheet: w, datasetSql: "SELECT 1", columns: cols, calcFields: [] });
    const b = await buildSpec(q, w, c.values, { width: 640, height: 360, forExport: true });
    const view = new vega.View(vega.parse(compile(b.spec as never).spec), { renderer: "none" });
    view.data("table", b.values);
    await view.runAsync();
    fs.writeFileSync(`/tmp/shots/${name}-${story ? "story" : "standard"}.svg`, await view.toSVG());
  }
});
