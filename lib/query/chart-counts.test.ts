// Charts must say how many blank values a summary left out, and how many rows sit behind each mark.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NativeEngine } from "@/lib/engine/native";
import { rowsToObjects } from "@/lib/engine/result";
import { blanksLeftOut, compileChart, methodLine } from "./chart";
import type { Worksheet } from "@/lib/model/schema";

let db: NativeEngine;
beforeAll(async () => {
  db = await NativeEngine.open();
});
afterAll(() => db.close?.());

const data = "SELECT * FROM (VALUES ('Math', 10.0), ('Math', NULL), ('Math', 6.0), ('Bio', NULL), ('Bio', 4.0), ('Bio', 4.0)) t(major, hours_studied)";
const columns = [{ name: "major", type: "VARCHAR" as const }, { name: "hours_studied", type: "DOUBLE" as const }];
const ws = (chart: Worksheet["chart"], agg: "avg" | "none") =>
  ({
    id: "w", name: "w", datasetId: "d", chart, detail: [], filters: [], createdAt: 0, updatedAt: 0,
    x: { field: "major", agg: "none", timeUnit: "none" }, y: { field: "hours_studied", agg, timeUnit: "none" },
    format: { sort: "none", numberFormat: "auto", palette: "categorical", showLabels: false, nulls: "show" },
  }) as Worksheet;

describe("group counts and blanks", () => {
  it("bar: n and blanks per group, plain labels", async () => {
    const q = compileChart({ worksheet: ws("bar", "avg"), datasetSql: data, columns, calcFields: [] });
    const v = rowsToObjects(await db.query(q.sql));
    const math = v.find((r) => r.x === "Math")!;
    expect([Number(math.n), Number(math.nb), Number(math.y)]).toEqual([2, 1, 8]);
    expect(blanksLeftOut(v)).toBe(2);
    expect(q.labels.title).toBe("Average hours studied by major");
    expect(q.labels.yTitle).toBe("Average hours studied");
    expect(methodLine(q.labels, v)).toMatch(/2 blank values left out$/);
  });
  it("box plot: blanks per group, outliers not double counted, all-blank groups still counted", async () => {
    const q = compileChart({ worksheet: ws("boxplot", "none"), datasetSql: data, columns, calcFields: [] });
    const v = rowsToObjects(await db.query(q.sql));
    expect(blanksLeftOut(v)).toBe(2);
    const withEmptyGroup = `${data} UNION ALL SELECT 'Art', NULL UNION ALL SELECT 'Art', NULL`;
    const v2 = rowsToObjects(await db.query(compileChart({ worksheet: ws("boxplot", "none"), datasetSql: withEmptyGroup, columns, calcFields: [] }).sql));
    expect(blanksLeftOut(v2)).toBe(4);
    expect(v2.filter((r) => r.kind === "box").map((r) => r.x).sort()).toEqual(["Bio", "Math"]);
  });

  it("box plot keeps a blank category group when blanks are shown, and drops it when hidden", async () => {
    const withBlankGroup = `${data} UNION ALL SELECT NULL, 3 UNION ALL SELECT NULL, 5 UNION ALL SELECT NULL, NULL`;
    const shown = ws("boxplot", "none");
    const v = rowsToObjects(await db.query(compileChart({ worksheet: shown, datasetSql: withBlankGroup, columns, calcFields: [] }).sql));
    const blank = v.find((r) => r.kind === "box" && r.x === null)!;
    expect(blank).toMatchObject({ n: 2, med: 4, nb: 1 });
    const hidden = { ...shown, format: { ...shown.format, nulls: "hide" as const } };
    const v2 = rowsToObjects(await db.query(compileChart({ worksheet: hidden, datasetSql: withBlankGroup, columns, calcFields: [] }).sql));
    expect(v2.some((r) => r.x === null)).toBe(false);
  });

  it("a title of only spaces falls back to the chart's own title, so axes are never blank", () => {
    const w = ws("bar", "avg");
    const blank = { ...w, format: { ...w.format, title: "   ", xTitle: " ", yTitle: "\t" } };
    const a = compileChart({ worksheet: w, datasetSql: data, columns, calcFields: [] }).labels;
    const b = compileChart({ worksheet: blank, datasetSql: data, columns, calcFields: [] }).labels;
    expect([b.title, b.xTitle, b.yTitle]).toEqual([a.title, a.xTitle, a.yTitle]);
    expect(b.xTitle.trim()).not.toBe("");
    const box = ws("boxplot", "none");
    const bb = compileChart({ worksheet: { ...box, format: { ...box.format, xTitle: "  ", yTitle: "  " } }, datasetSql: data, columns, calcFields: [] }).labels;
    expect(bb.xTitle.trim() && bb.yTitle.trim()).toBeTruthy();
  });
});
