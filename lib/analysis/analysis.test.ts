import { describe, expect, it } from "vitest";
import { recommend, suitability } from "./recommend";
import { explain } from "./explain";
import { issuesFor } from "./profile";
import type { Worksheet } from "@/lib/model/schema";

const penguins = [
  { name: "species", type: "VARCHAR" as const, distinct: 3 },
  { name: "island", type: "VARCHAR" as const, distinct: 3 },
  { name: "bill_length_mm", type: "DOUBLE" as const },
  { name: "body_mass_g", type: "BIGINT" as const },
  { name: "year", type: "BIGINT" as const, distinct: 3 },
];

const ws = (o: Partial<Worksheet>): Worksheet => ({
  id: "w",
  name: "s",
  datasetId: "d",
  chart: "bar",
  detail: [],
  filters: [],
  format: { sort: "none", numberFormat: "auto", palette: "categorical", showLabels: false, nulls: "show" },
  createdAt: 0,
  updatedAt: 0,
  ...o,
});

describe("recommendations", () => {
  it("suggests a labeled average bar, histogram, box plot and scatter for penguins", () => {
    const r = recommend(penguins);
    expect(r.map((x) => x.chart)).toEqual(expect.arrayContaining(["bar", "histogram", "boxplot", "scatter"]));
    expect(r[0]).toMatchObject({ chart: "bar", x: { field: "species" }, y: { field: "bill_length_mm", agg: "avg" } });
    expect(r.every((x) => x.reason.length > 20)).toBe(true);
    expect(r.some((x) => x.y?.field === "year")).toBe(false);
  });
  it("flags unsuitable types", () => {
    expect(suitability("scatter", { name: "species", type: "VARCHAR" }, { name: "b", type: "DOUBLE" })).toMatch(/number on both/);
    expect(suitability("bar", { name: "species", type: "VARCHAR" }, undefined)).toBeNull();
  });
});

describe("explanations never state conclusions", () => {
  it("describes encoding and limits only", () => {
    for (const chart of ["bar", "stacked_bar", "line", "area", "scatter", "histogram", "boxplot", "heatmap", "map", "table"] as const) {
      const e = explain(ws({ chart, x: { field: "species", agg: "none", timeUnit: "none" }, y: { field: "body_mass_g", agg: "avg", timeUnit: "none" } }));
      const all = [...e.shows, ...e.cannot, ...e.checks].join(" ");
      expect(e.shows.length).toBeGreaterThan(0);
      expect(all).not.toMatch(/\b(heavier|larger than|higher than|proves|therefore|significantly (higher|lower))\b/i);
    }
  });
});

describe("profile issues", () => {
  it("reports blanks, whitespace and numbers stored as text", () => {
    const i = issuesFor({ name: "fee", type: "VARCHAR", rows: 100, nulls: 30, distinct: 50, min: null, max: null, mean: null, untrimmed: 4, numericLike: 70, top: [] });
    expect(i.map((x) => x.kind)).toEqual(["nulls", "whitespace", "numeric_text"]);
    expect(i[0]!.severity).toBe("warn");
  });
});
