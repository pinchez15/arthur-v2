// Temporal values reach Vega as UTC instants, so a month is the same month on every viewer's clock.
import { describe, expect, it } from "vitest";
import { toUtcMs, utcInstants } from "./render";

describe("UTC instants", () => {
  it("reads dates and wall-clock timestamps as UTC, and honors an explicit offset", () => {
    expect(toUtcMs("2026-01-01")).toBe(Date.UTC(2026, 0, 1));
    expect(toUtcMs("2026-01-01 03:04:05")).toBe(Date.UTC(2026, 0, 1, 3, 4, 5));
    expect(toUtcMs("2026-01-01T03:04:05.250")).toBe(Date.UTC(2026, 0, 1, 3, 4, 5, 250));
    expect(toUtcMs("2026-01-01 03:04:05+00")).toBe(Date.UTC(2026, 0, 1, 3, 4, 5));
    expect(toUtcMs("2026-01-01 03:04:05-05:00")).toBe(Date.UTC(2026, 0, 1, 8, 4, 5));
    expect(new Date(toUtcMs("0044-03-15") as number).getUTCFullYear()).toBe(44);
    expect(toUtcMs("Gentoo")).toBe("Gentoo");
    expect(toUtcMs(12)).toBe(12);
  });

  it("converts only the temporal fields, in layers too", () => {
    const spec = { layer: [{ encoding: { x: { field: "x", type: "temporal" }, y: { field: "y", type: "quantitative" } } }] };
    const rows: Record<string, unknown>[] = [{ x: "2026-02-01", y: "2026-02-01" }];
    utcInstants(spec, rows);
    expect(rows[0]).toEqual({ x: Date.UTC(2026, 1, 1), y: "2026-02-01" });
  });
});
