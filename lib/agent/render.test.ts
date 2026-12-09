// Agent rendering: the same compile, engine, story style and check as the website, from inline data.
import { describe, expect, it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { renderForAgent, RenderError, RenderInput } from "./render";

const penguins = readFileSync(path.join(process.cwd(), "public/samples/penguins.csv"), "utf8");
const out = process.env.SHOTS;

describe("renderForAgent", () => {
  it("draws a story-style bar chart from CSV with the author's headline and focus", async () => {
    const r = await renderForAgent(RenderInput.parse({ csv: penguins, chart: "bar", x: { field: "species" }, y: { field: "body_mass_g", agg: "avg" }, headline: "Gentoo penguins are the heaviest by far", focus: ["Gentoo"], source: "Palmer Station LTER" }));
    expect(r.png.subarray(1, 4).toString()).toBe("PNG");
    expect(r.svg).toContain("Gentoo penguins are the heaviest by far");
    expect(r.svg).toContain("Source: Palmer Station LTER");
    expect(r.width).toBe(1600);
    expect(r.check.findings.filter((f) => f.severity === "high")).toEqual([]);
    if (out) writeFileSync(path.join(out, "agent-bar.png"), r.png);
  });

  it("reads rows as well as CSV, and a missing headline is flagged by the story check", async () => {
    const rows = [{ month: "2026-01-01", sales: 10 }, { month: "2026-02-01", sales: 14 }, { month: "2026-03-01", sales: 19 }];
    const r = await renderForAgent(RenderInput.parse({ rows, chart: "line", x: { field: "month", timeUnit: "month" }, y: { field: "sales", agg: "sum" } }));
    expect(r.check.findings.map((f) => f.rule)).toContain("title.takeaway");
    if (out) writeFileSync(path.join(out, "agent-line.png"), r.png);
  });

  it("names the real columns when the agent gets one wrong", async () => {
    await expect(renderForAgent(RenderInput.parse({ csv: penguins, chart: "bar", x: { field: "Species" }, y: { field: "body_mass_g", agg: "avg" } }))).rejects.toThrow(/no column named "Species".*species/);
  });

  it("refuses both or neither data forms", () => {
    expect(RenderInput.safeParse({ chart: "bar" }).success).toBe(false);
    expect(RenderInput.safeParse({ chart: "bar", csv: "a\n1", rows: [{ a: 1 }] }).success).toBe(false);
  });

  it("text in the data can't reach SQL: a column named with a quote still works", async () => {
    const r = await renderForAgent(RenderInput.parse({ csv: `"it's",n\na,1\nb,2\n`, chart: "bar", x: { field: "it's" }, y: { field: "n", agg: "sum" }, headline: "A and B are close" }));
    expect(r.rowCount).toBe(2);
    await expect(renderForAgent(RenderInput.parse({ csv: "a,n\nx,1\n", chart: "bar", x: { field: "a" }, y: { field: "n" }, headline: "h" }))).resolves.toBeTruthy();
  });

  it("a table renders too", async () => {
    const r = await renderForAgent(RenderInput.parse({ csv: penguins, chart: "table", columns: [{ field: "species" }, { field: "island" }, { field: "body_mass_g" }], headline: "Penguin measurements" }));
    expect(r.svg).toContain("Penguin measurements");
  });

  void RenderError;
});
