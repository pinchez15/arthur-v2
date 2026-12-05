import { describe, expect, it } from "vitest";
import { emptyProject, type Worksheet } from "@/lib/model/schema";
import { fileNameFor, fingerprint, tableSvg, withFooterSvg } from "./export";

const ws: Worksheet = { id: "w", name: "Mass by species", datasetId: "d", chart: "bar", detail: [], filters: [], format: { sort: "none", numberFormat: "auto", palette: "categorical", showLabels: false, nulls: "show" }, createdAt: 0, updatedAt: 0, x: { field: "species", agg: "none", timeUnit: "none" } };

describe("export helpers", () => {
  it("fingerprint ignores names and notes but tracks definition and data", () => {
    const p = emptyProject("p", "local");
    p.datasets.push({ id: "d", name: "d", base: { kind: "source", sourceId: "s" }, steps: [], cursor: 0, calcFields: [] });
    const a = fingerprint(p, ws);
    expect(fingerprint(p, { ...ws, name: "renamed", notes: "hi", updatedAt: 9 })).toBe(a);
    expect(fingerprint(p, { ...ws, chart: "line" })).not.toBe(a);
    p.datasets[0]!.steps.push({ id: "s1", at: 0, op: "trim", columns: ["species"] });
    expect(fingerprint(p, ws)).toBe(a); // not applied yet (cursor 0)
    p.datasets[0]!.cursor = 1;
    expect(fingerprint(p, ws)).not.toBe(a);
  });
  it("footer extends the SVG and escapes text", () => {
    const out = withFooterSvg('<svg width="100" height="50" viewBox="0 0 100 50"><rect/></svg>', ["Source: <Survey> & co"]);
    expect(out).toContain('height="86"');
    expect(out).toContain('viewBox="0 0 100 86"');
    expect(out).toContain("&lt;Survey&gt; &amp; co");
  });
  it("table SVG and safe file names", () => {
    expect(tableSvg("T", [{ key: "a", title: "A", numeric: true }], [{ a: 1234.5 }], 400, 300)).toContain("1,234.5");
    expect(fileNameFor({ ...ws, format: { ...ws.format, title: "Avg / mass: by species?" } }, "png")).toBe("avg-mass-by-species.png");
  });
});
