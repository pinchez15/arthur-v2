// Footer text must stay inside the image whatever the user types (round-4 blocker).
import { describe, expect, it } from "vitest";
import { estimateWidth, footerHeight, maxFooterLines, SIZES, textScale, withFooterSvg, wrapFooter } from "./export";

const pad = (t: number) => 16 * t;
const font = (t: number) => 13 * t;

describe("footer wrapping", () => {
  for (const [id, s] of Object.entries(SIZES)) {
    const t = textScale(s.width);
    it(`${id}: a run of wide glyphs wraps inside the width`, () => {
      const lines = wrapFooter([`Source: ${"W".repeat(400)}`], { width: s.width, height: s.height, t });
      for (const l of lines) expect(estimateWidth(l, font(t))).toBeLessThanOrEqual(s.width - pad(t) * 2);
    });
    it(`${id}: a very long note is capped to a quarter of the height and ends with an ellipsis`, () => {
      const lines = wrapFooter([`Source: ${"word ".repeat(1000)}`, "Average · 3 cleaning steps applied"], { width: s.width, height: s.height, t });
      expect(lines.length).toBe(maxFooterLines(s.height, t));
      expect(footerHeight(lines, t)).toBeLessThanOrEqual(s.height * 0.25);
      expect(lines.at(-1)!.endsWith("…")).toBe(true);
    });
  }
  it("keeps short lines whole", () => {
    expect(wrapFooter(["Source: Palmer Station LTER"], { width: 1600, t: 2 })).toEqual(["Source: Palmer Station LTER"]);
  });
  it("pins long SVG lines to their measured width so another font can't overflow", () => {
    const line = wrapFooter([`Source: ${"W".repeat(200)}`], { width: 800, t: 1.15 })[0]!;
    const svg = withFooterSvg('<svg width="800" height="400" viewBox="0 0 800 400"><rect/></svg>', [line], 1.15);
    const m = svg.match(/textLength="([\d.]+)"/);
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBeLessThanOrEqual(800 - 2 * pad(1.15));
  });
});

import { assertWellFormedSvg } from "./export";
describe("SVG footer with replacement-pattern characters", () => {
  it("keeps one well-formed document whatever the note contains", () => {
    for (const note of ["Budget $& notes", "Costs $1 and $2", "$` before $' after", "$$ doubled", "<b>&amp;</b>"]) {
      const svg = withFooterSvg('<svg width="800" height="400" viewBox="0 0 800 400"><rect/></svg>', [`Source: ${note}`], 1.15);
      expect(svg.match(/<\/svg>/g)).toHaveLength(1);
      expect(() => assertWellFormedSvg(svg)).not.toThrow();
      expect(svg).toContain(note.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/'/g, "&#39;"));
    }
  });
  it("refuses a malformed SVG", () => {
    expect(() => assertWellFormedSvg('<svg width="1"></svg></svg>')).toThrow(/malformed/);
  });
});

describe("transparent background (PRD §7.8)", () => {
  it("paints no background under a transparent table or footer, and white otherwise", async () => {
    const { tableSvg, withFooterSvg } = await import("./export");
    const cols = [{ key: "a", title: "A", numeric: false }];
    const white = /<rect[^>]*fill="#ffffff"/;
    expect(tableSvg("T", cols, [{ a: "x" }], 400, 300)).toMatch(white);
    expect(tableSvg("T", cols, [{ a: "x" }], 400, 300, 1, true)).not.toMatch(white);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"></svg>';
    expect(withFooterSvg(svg, ["Source: x"])).toMatch(white);
    expect(withFooterSvg(svg, ["Source: x"], 1, undefined, true)).not.toMatch(white);
  });
});
