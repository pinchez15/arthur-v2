import { afterAll, beforeAll, describe, expect, it } from "vitest";
import path from "node:path";
import { NativeEngine } from "@/lib/engine/native";
import { importSql } from "@/lib/engine/ingest";
import { rowsToObjects } from "@/lib/engine/result";
import type { Column, Worksheet } from "@/lib/model/schema";
import { compileChart } from "./chart";
import { compileDataset } from "./pipeline";
import { projectWith } from "@/tests/helpers/project";

let db: NativeEngine;
let cols: Column[];
let dsSql: string;

beforeAll(async () => {
  db = await NativeEngine.open();
  await db.run(importSql("src_bench", path.resolve("tests/fixtures/bench-10k.csv"), { format: "csv", header: true, nullValues: [], types: { id: "BIGINT", value: "BIGINT" } }));
  cols = await db.describe("SELECT * EXCLUDE (__rid) FROM src_bench LIMIT 0");
  const p = projectWith([{ id: "s", table: "src_bench", columns: cols }], [{ id: "d" }]);
  dsSql = (await compileDataset(p, "d")).sql;
});
afterAll(() => db.close());

const ws = (w: Partial<Worksheet>): Worksheet => ({
  id: "w",
  name: "w",
  datasetId: "d",
  chart: "bar",
  detail: [],
  filters: [],
  format: { sort: "none", numberFormat: "auto", palette: "categorical", showLabels: false, nulls: "show" },
  createdAt: 0,
  updatedAt: 0,
  ...w,
});

async function chart(w: Partial<Worksheet>, calcFields: { id: string; name: string; expr: string }[] = []) {
  const q = compileChart({ worksheet: ws(w), datasetSql: dsSql, columns: cols, calcFields });
  return { q, rows: rowsToObjects(await db.query(q.sql)) };
}

describe("chart compiler on the fixture (10,000 rows)", () => {
  it("bar: sum of value by category matches the generator's expected sums", async () => {
    const { q, rows } = await chart({ chart: "bar", x: { field: "category", agg: "none", timeUnit: "none" }, y: { field: "value", agg: "sum", timeUnit: "none" } });
    expect(q.labels.aggregation).toBe("Sum of value by category");
    // 100 cycles of 100 rows: category c sums to 100 * (10c + 450)
    expect(rows.map((r) => r.y)).toEqual(Array.from({ length: 10 }, (_, c) => 100 * (10 * c + 450)));
  });

  it("bar: a measure without an aggregate defaults to sum and says so", async () => {
    const { q } = await chart({ chart: "bar", x: { field: "category", agg: "none", timeUnit: "none" }, y: { field: "value", agg: "none", timeUnit: "none" } });
    expect(q.labels.yTitle).toBe("Sum of value");
  });

  it("bar: count of rows when no measure", async () => {
    const { rows } = await chart({ chart: "bar", x: { field: "category", agg: "none", timeUnit: "none" } });
    expect(rows.every((r) => r.y === 1000)).toBe(true);
  });

  it("filters and top-N with plain-language notes", async () => {
    const { q, rows } = await chart({
      chart: "bar",
      x: { field: "category", agg: "none", timeUnit: "none" },
      y: { field: "value", agg: "avg", timeUnit: "none" },
      filters: [
        { id: "f1", kind: "range", field: "value", min: 10, max: null },
        { id: "f2", kind: "top_n", field: "category", n: 3, by: { field: "value", agg: "sum", timeUnit: "none" }, direction: "top" },
      ],
    });
    expect(rows.map((r) => r.x)).toEqual([7, 8, 9]);
    expect(q.labels.notes).toEqual(["value ≥ 10", "Top 3 category by sum of value"]);
  });

  it("histogram: bin counts add up to the non-null rows", async () => {
    const { rows } = await chart({ chart: "histogram", x: { field: "value", agg: "none", timeUnit: "none" }, format: { sort: "none", numberFormat: "auto", palette: "categorical", showLabels: false, nulls: "show", binCount: 10 } });
    expect(rows.length).toBe(10);
    expect(rows.reduce((a, r) => a + Number(r.y), 0)).toBe(9900);
    expect(rows[0]!.x).toBe(1);
    expect(rows.at(-1)!.x2).toBe(99);
  });

  it("box plot: quartiles computed in SQL from all observations", async () => {
    const { rows } = await chart({ chart: "boxplot", y: { field: "value", agg: "none", timeUnit: "none" } });
    const box = rows.find((r) => r.kind === "box")!;
    expect(box).toMatchObject({ lo: 1, hi: 99, med: 50, n: 9900 });
    expect(box.q1).toBe(25); // (n-1)*0.25 = 2474.75 → both neighbours are 25
  });

  it("scatter: deterministic sample with total count", async () => {
    const a = await chart({ chart: "scatter", x: { field: "id", agg: "none", timeUnit: "none" }, y: { field: "value", agg: "none", timeUnit: "none" } });
    const b = await chart({ chart: "scatter", x: { field: "id", agg: "none", timeUnit: "none" }, y: { field: "value", agg: "none", timeUnit: "none" } });
    expect(a.rows.length).toBe(5000);
    expect(a.rows[0]!.n).toBe(9900);
    expect(a.rows.map((r) => r.x)).toEqual(b.rows.map((r) => r.x));
  });

  it("heatmap and table", async () => {
    const h = await chart({ chart: "heatmap", x: { field: "category", agg: "none", timeUnit: "none" }, y: { field: "category", agg: "none", timeUnit: "none" } });
    expect(h.rows.length).toBe(10);
    const t = await chart({ chart: "table", x: { field: "category", agg: "none", timeUnit: "none" }, detail: [{ field: "value", agg: "max", timeUnit: "none" }] });
    expect(t.rows[0]).toEqual({ f0: 0, f1: 90 });
  });

  it("calculated fields: row-level and aggregate", async () => {
    const { rows } = await chart(
      { chart: "bar", x: { field: "band", agg: "none", timeUnit: "none" }, y: { field: "avg value", agg: "none", timeUnit: "none" } },
      [
        { id: "c1", name: "band", expr: 'IF(value >= 50, "high", "low")' },
        { id: "c2", name: "avg value", expr: "ROUND(AVG(value), 1)" },
      ],
    );
    expect(rows).toEqual([
      { x: "high", y: 74.5 },
      { x: "low", y: 25 },
    ]);
  });
});
