// The checklist credits "Choose a chart" only for a sheet that makes a drawable chart.
import { describe, expect, it } from "vitest";
import { emptyProject, type Project, type Worksheet } from "@/lib/model/schema";
import { railSteps, sheetMakesAChart } from "./assignment";

function project(): Project {
  const p = emptyProject("Lab", "local");
  p.sources.push({ id: "src_1", name: "s", fileName: "s.csv", size: 1, options: { format: "csv", header: true, types: {}, nullValues: [] }, table: "src_1", columns: [{ name: "major", type: "VARCHAR" }, { name: "hours", type: "DOUBLE" }], rowCount: 2, stored: true, status: "ready", addedAt: 0, version: 1 } as Project["sources"][number]);
  p.datasets.push({ id: "ds_1", name: "s", base: { kind: "source", sourceId: "src_1" }, steps: [], cursor: 0, calcFields: [] });
  return p;
}
const sheet = (o: Partial<Worksheet>): Worksheet =>
  ({ id: "w", name: "w", datasetId: "ds_1", chart: "bar", detail: [], filters: [], createdAt: 0, updatedAt: 0, format: { sort: "none", numberFormat: "auto", palette: "categorical", showLabels: false, nulls: "show" }, ...o }) as Worksheet;
const f = (field: string, agg: "none" | "avg" = "none") => ({ field, agg, timeUnit: "none" as const });

describe("Choose a chart step", () => {
  it("is not done for an empty sheet or one that can't draw", () => {
    const p = project();
    expect(sheetMakesAChart(p, sheet({}))).toBe(false);
    // A box plot of a text field can't draw.
    expect(sheetMakesAChart(p, sheet({ chart: "boxplot", x: f("hours"), y: f("major") }))).toBe(false);
  });
  it("is done once a sheet compiles", () => {
    const p = project();
    p.worksheets.push(sheet({ x: f("major"), y: f("hours", "avg") }));
    expect(railSteps(p).find((s) => s.id === "chart")!.done).toBe(true);
  });
});
