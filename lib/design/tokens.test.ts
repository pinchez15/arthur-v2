import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHART, COLOR } from "./tokens";

const css = readFileSync("app/globals.css", "utf8");
const cssVar = (name: string) => css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`, "i"))?.[1]?.toLowerCase();
const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

describe("chart tokens mirror the CSS design tokens", () => {
  it("colours", () => {
    for (const [k, v] of Object.entries(COLOR)) expect(cssVar(kebab(k)), k).toBe(v);
  });
  it("categorical palette and axis", () => {
    CHART.categorical.forEach((c, i) => expect(cssVar(`chart-${i + 1}`)).toBe(c));
    expect(cssVar("chart-axis")).toBe(CHART.axis);
  });
});
