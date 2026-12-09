// Story style (PRD §7.9): presentation-only rules applied after the standard theme.
import { describe, expect, it } from "vitest";
import * as vega from "vega";
import { compile } from "vega-lite";
import { compileChart } from "@/lib/query/chart";
import { buildSpec, utcInstants } from "@/lib/chart/render";
import { CHART, COLOR } from "@/lib/design/tokens";
import { Project, type Worksheet } from "@/lib/model/schema";
import { fingerprint } from "@/lib/chart/export";
import { BARS, CASES, cols, lineRows, ref, stackRows, ws } from "@/tests/helpers/story";
import golden from "@/tests/fixtures/story-off-specs.json";
import { applyStoryStyle, contrast, CONTEXT, grayRamp, MAX_DIRECT_LABELS } from "./style";
import { ChartFormat, MAX_FOCUS, newWorksheet, StoryBrief, BRIEF_LIMITS } from "@/lib/model/schema";
import { toggleFocus } from "./values";
import { byTotal } from "./style";

type Spec = Record<string, unknown>;
type Enc = Record<string, Record<string, unknown>>;

async function built(w: Worksheet, values: Record<string, unknown>[]) {
  const q = compileChart({ worksheet: w, datasetSql: "SELECT 1", columns: cols, calcFields: [] });
  return buildSpec(q, w, values);
}
const layers = (s: Spec) => ((s.layer as Spec[] | undefined) ?? [s]);
const enc = (s: Spec, i = 0) => layers(s)[i]!.encoding as Enc;

describe("story style off", () => {
  // Golden specs were rendered by the code before story style existed (tests/fixtures/story-off-specs.json).
  for (const [name, c] of Object.entries(CASES)) {
    it(`${name}: unchanged from the pre-engine renderer when story is absent or false`, async () => {
      const absent = await built(ws(c.w), c.values);
      const off = await built(ws({ ...c.w, format: { ...c.w.format, story: false, focus: ["Zanzibarite"] } }), c.values);
      expect(JSON.parse(JSON.stringify(absent.spec))).toEqual((golden as Record<string, unknown>)[name]);
      expect(JSON.parse(JSON.stringify(off.spec))).toEqual((golden as Record<string, unknown>)[name]);
    });
  }
});

describe("story style on", () => {
  for (const [name, c] of Object.entries(CASES)) {
    it(`${name}: compiles under ast mode, loads nothing, leaves the data alone`, async () => {
      const values = structuredClone(c.values);
      const b = await built(ws({ ...c.w, format: { ...c.w.format, story: true, focus: ["Zanzibarite", "Dream"] } }), values);
      expect(values).toEqual(c.values);
      // The only change to the drawn data is dates as UTC instants (lib/chart/render utcInstants).
      const expected = structuredClone(c.values);
      utcInstants(b.spec, expected);
      expect(b.values).toEqual(expected);
      const vg = compile(b.spec as never).spec;
      expect(() => vega.parse(vg, undefined, { ast: true })).not.toThrow();
      expect(JSON.stringify(vg)).not.toMatch(/"url"/);
      const config = b.spec.config as Record<string, Record<string, unknown>>;
      expect(config.axis!.grid).toBe(false);
      expect(config.axisQuantitative).toMatchObject({ domain: false, ticks: false });
    });
  }

  it("is deterministic", async () => {
    const w = ws({ ...CASES.lineSplit!.w, format: { story: true, focus: ["Dream"] } });
    expect(JSON.stringify((await built(w, CASES.lineSplit!.values)).spec)).toBe(JSON.stringify((await built(w, CASES.lineSplit!.values)).spec));
  });

  it("bars: focus categories take the accent, the rest go gray, through a fixed scale (no expressions)", async () => {
    const b = await built(ws({ chart: "bar", x: ref("species"), y: ref("mass", "avg"), format: { story: true, focus: ["Plinthwick"] } }), BARS);
    const color = enc(b.spec).color!;
    expect(color.legend).toBeNull();
    const scale = color.scale as { domain: unknown[]; range: string[] };
    expect(scale.domain).toEqual(BARS.map((r) => r.x));
    expect(scale.range).toEqual(BARS.map((r) => (r.x === "Plinthwick" ? CHART.categorical[0] : CONTEXT)));
    expect(JSON.stringify(b.spec)).not.toMatch(/indexof|datum\.x ===/);
  });

  it("bars: the sheet's chosen color is the accent", async () => {
    const b = await built(ws({ chart: "bar", x: ref("species"), y: ref("mass", "avg"), format: { story: true, focus: ["Plinthwick"], color: "#6a4ce2" } }), BARS);
    expect((enc(b.spec).color!.scale as { range: string[] }).range).toContain("#6a4ce2");
  });

  it("bars: no focus means one color for every bar, never a palette", async () => {
    const b = await built(ws({ chart: "bar", x: ref("species"), y: ref("mass", "avg"), format: { story: true } }), BARS);
    expect(enc(b.spec).color).toBeUndefined();
    expect((b.spec.config as Enc).bar!.fill).toBe(CHART.categorical[0]);
  });

  it("bars: unordered categories sort by value unless the author chose an order", async () => {
    const v = await built(ws({ chart: "bar", x: ref("species"), y: ref("mass", "avg"), format: { story: true, showLabels: true } }), BARS);
    const byValue = [...BARS].sort((a, b) => b.y - a.y).map((r) => r.x);
    for (const l of layers(v.spec)) expect((l.encoding as Enc).x!.sort).toEqual(byValue);
    const h = await built(ws({ chart: "bar", y: ref("species"), x: ref("mass", "avg"), format: { story: true } }), BARS);
    expect(enc(h.spec).y!.sort).toEqual(byValue);
    const chosen = await built(ws({ chart: "bar", x: ref("species"), y: ref("mass", "avg"), format: { story: true, sort: "x_asc" } }), BARS);
    expect(enc(chosen.spec).x!.sort).toBe("ascending");
    const numeric = await built(ws({ chart: "bar", x: ref("flipper"), y: ref("mass", "avg"), format: { story: true } }), [{ x: 1, y: 3 }, { x: 2, y: 5 }]);
    expect(enc(numeric.spec).x!.sort).toBe("ascending");
  });

  it("splits with no focus: one color, hairlines between segments, labels instead of a legend", async () => {
    const b = await built(ws({ ...CASES.stacked!.w, format: { story: true } }), stackRows(["Biscoe", "Dream", "Torgersen"]));
    const base = layers(b.spec)[0]!;
    const color = (base.encoding as Enc).color!;
    expect((color.scale as { range: string[] }).range).toEqual([CHART.categorical[0], CHART.categorical[0], CHART.categorical[0]]);
    expect(color.legend).toBeNull();
    expect(base.mark).toMatchObject({ stroke: COLOR.canvas, strokeWidth: 1 });
    expect((base.encoding as Enc).order).toEqual({ field: "c", sort: "ascending" });
    expect(layers(b.spec).some((l) => (l.mark as { type?: string }).type === "text")).toBe(true);
  });

  it("more series than labels can name and no focus: distinct grays and the legend stay", async () => {
    const seven = ["Sa", "Sb", "Sc", "Sd", "Se", "Sf", "Sg"];
    const b = await built(ws({ ...CASES.stacked!.w, format: { story: true } }), stackRows(seven));
    const color = enc(b.spec).color!;
    const range = (color.scale as { range: string[] }).range;
    expect(range).toEqual(grayRamp(7));
    expect(new Set(range).size).toBe(7);
    for (const c of range) expect(CHART.categorical).not.toContain(c);
    expect(color.legend).not.toBeNull();
  });

  it("area and grouped bars get labels too; grouped bars sit side by side", async () => {
    const a = await built(ws({ ...CASES.area!.w, format: { story: true } }), lineRows(["Biscoe", "Dream"]));
    expect(enc(a.spec).color!.legend).toBeNull();
    expect((layers(a.spec).at(-1)!.mark as { type: string; align: string }).align).toBe("right");
    const g = await built(ws({ chart: "bar", x: ref("species"), y: ref("mass", "avg"), color: ref("island"), format: { story: true, focus: ["Dream"] } }), stackRows(["Biscoe", "Dream", "Torgersen"]));
    expect(enc(g.spec).xOffset).toMatchObject({ field: "c" });
    const label = layers(g.spec).at(-1)!;
    expect(label.mark).toMatchObject({ type: "text", angle: 270 });
    expect((label.encoding as Enc).xOffset).toMatchObject({ field: "c" });
  });

  it("stacked labels land inside their own segment of the largest stack (scenegraph)", async () => {
    const values = [
      { x: "Zanzibarite", c: "Biscoe", y: 20 },
      { x: "Zanzibarite", c: "Dream", y: 180 },
      { x: "Quokkalith", c: "Biscoe", y: 50 },
      { x: "Quokkalith", c: "Dream", y: 30 },
    ];
    const b = await built(ws({ ...CASES.stacked!.w, format: { story: true } }), values);
    const view = new vega.View(vega.parse(compile({ ...b.spec, width: 400, height: 300, autosize: undefined } as never).spec, undefined, { ast: true }), { renderer: "none" });
    view.data("table", b.values);
    await view.runAsync();
    type Item = { x?: number; y?: number; width?: number; height?: number; text?: string; datum?: Record<string, unknown>; mark?: { marktype: string }; items?: Item[] };
    type Abs = { x: number; y: number; item: Item };
    const all: Abs[] = [];
    // Scenegraph positions are relative to their group; accumulate the offsets.
    const walk = (n: Item, ox: number, oy: number) => {
      const x = ox + (n.x ?? 0), y = oy + (n.y ?? 0);
      if (n.mark) all.push({ x, y, item: n });
      const inGroup = n.mark?.marktype === "group";
      for (const c of n.items ?? []) walk(c, inGroup ? x : ox, inGroup ? y : oy);
    };
    walk((view.scenegraph() as unknown as { root: Item }).root, 0, 0);
    const rects = all.filter((a) => a.item.mark?.marktype === "rect" && a.item.datum?.x === "Zanzibarite" && a.item.datum?.c);
    const texts = all.filter((a) => a.item.mark?.marktype === "text" && a.item.datum?.c !== undefined && typeof a.item.text === "string");
    expect(texts.map((t) => t.item.text).sort()).toEqual(["Biscoe", "Dream"]);
    for (const t of texts) {
      const r = rects.find((a) => a.item.datum?.c === t.item.text)!;
      expect(t.x).toBeGreaterThanOrEqual(r.x);
      expect(t.x).toBeLessThanOrEqual(r.x + r.item.width!);
      expect(t.y).toBeGreaterThanOrEqual(r.y);
      expect(t.y).toBeLessThanOrEqual(r.y + r.item.height!);
    }
    // The largest stack is drawn first: value order beats alphabetical.
    const first = Math.min(...all.filter((a) => a.item.mark?.marktype === "rect" && a.item.datum?.c).map((a) => a.x));
    expect(rects.every((r) => r.x === first)).toBe(true);
    view.finalize();
  });

  it("lines: end labels replace the legend, text meets contrast; past the limit only the focus is named", async () => {
    const few = await built(ws({ ...CASES.lineSplit!.w, format: { story: true, focus: ["Dream"] } }), lineRows(["Biscoe", "Dream", "Torgersen"]));
    const label = layers(few.spec).at(-1)!;
    expect(label.mark).toMatchObject({ type: "text", fontSize: 14, fontWeight: 600 });
    expect(enc(few.spec).color!.legend).toBeNull();
    expect((enc(few.spec).color!.scale as { range: string[] }).range).toEqual([CONTEXT, CHART.categorical[0], CONTEXT]);
    const text = ((label.encoding as Enc).fill!.scale as { range: string[] }).range;
    expect(text).toEqual([COLOR.body, CHART.categorical[0], COLOR.body]);
    for (const c of text) expect(contrast(c, COLOR.canvas)).toBeGreaterThanOrEqual(3); // AA for 14 px bold

    const names = Array.from({ length: MAX_DIRECT_LABELS + 2 }, (_, i) => `S${String.fromCharCode(65 + i)}`);
    const many = await built(ws({ ...CASES.lineSplit!.w, format: { story: true, focus: ["SB"] } }), lineRows(names));
    const keep = (layers(many.spec).at(-1)!.transform as Record<string, unknown>[]).find((t) => (t.filter as { oneOf?: unknown[] })?.oneOf);
    expect((keep!.filter as { oneOf: unknown[] }).oneOf).toEqual(["SB"]);
    const none = await built(ws({ ...CASES.lineSplit!.w, format: { story: true } }), lineRows(names));
    expect(layers(none.spec).some((l) => (l.mark as { type?: string })?.type === "text")).toBe(false);
    expect(enc(none.spec).color!.legend).not.toBeNull();
  });

  it("focus matches numbers and text alike; temporal bars are never re-sorted", async () => {
    const nums = [3, 1, 2].map((x) => ({ x, y: x * 2 }));
    const b = await built(ws({ chart: "bar", x: ref("flipper"), y: ref("mass", "avg"), format: { story: true, focus: ["3"] } }), nums);
    expect((enc(b.spec).color!.scale as { range: string[] }).range).toEqual([CHART.categorical[0], CONTEXT, CONTEXT]);
    const days = ["2024-01-01", "2024-02-01"].map((x, i) => ({ x, y: i + 1 }));
    const t = await built(ws({ chart: "bar", x: { field: "day", agg: "none", timeUnit: "month" }, y: ref("mass", "sum"), format: { story: true } }), days);
    expect(Array.isArray(enc(t.spec).x!.sort)).toBe(false);
  });

  it("charts that carry meaning in color (heatmap, histogram, box plot) are only decluttered", async () => {
    for (const name of ["heatmap", "histogram", "boxplot"] as const) {
      const c = CASES[name]!;
      const off = await built(ws(c.w), c.values);
      const on = await built(ws({ ...c.w, format: { story: true, focus: ["Zanzibarite"] } }), c.values);
      expect({ ...on.spec, config: undefined }).toEqual({ ...off.spec, config: undefined });
    }
  });

  it("does not mutate its input spec", () => {
    const spec = { mark: "bar", encoding: { x: { field: "x", type: "ordinal" }, y: { field: "y", type: "quantitative" } }, config: { axis: { grid: true } } };
    const copy = structuredClone(spec);
    applyStoryStyle(spec, ws({ format: { story: true, focus: ["Plinthwick"] } }), BARS);
    expect(spec).toEqual(copy);
  });
});

describe("manifests", () => {
  const old = {
    manifestVersion: 1,
    id: "prj_old",
    name: "Saved before the engine",
    mode: "local",
    createdAt: 1,
    updatedAt: 1,
    worksheets: [{ id: "w1", name: "Sheet 1", datasetId: "d1", chart: "bar", x: ref("species"), format: { sort: "none", numberFormat: "auto", palette: "categorical", showLabels: false, nulls: "show" }, createdAt: 1, updatedAt: 1 }],
  };

  it("an old manifest parses, gets an empty brief, and its sheets stay in the standard theme", () => {
    const p = Project.parse(old);
    expect(p.brief).toEqual({ audience: "", action: "", mainPoint: "" });
    expect("story" in p.worksheets[0]!.format).toBe(false);
    expect("focus" in p.worksheets[0]!.format).toBe(false);
  });

  it("parsing doesn't change an old sheet's export fingerprint", () => {
    const p = Project.parse(old);
    const asSaved = { ...p, worksheets: old.worksheets } as unknown as typeof p;
    expect(fingerprint(p, p.worksheets[0]!)).toBe(fingerprint(asSaved, { ...p.worksheets[0]!, format: old.worksheets[0]!.format } as Worksheet));
  });
});

describe("new worksheets (PRD §11 gate)", () => {
  it("start in story style, even when the caller passes a format; an explicit off is kept", () => {
    const base = { id: "w1", datasetId: "d", name: "Sheet 1", now: 5 };
    expect(newWorksheet(base).format.story).toBe(true);
    expect(newWorksheet({ ...base, format: ws({}).format }).format.story).toBe(true);
    expect(newWorksheet({ ...base, format: { ...ws({}).format, story: false } }).format.story).toBe(false);
    expect(newWorksheet(base)).toMatchObject({ chart: "bar", createdAt: 5, updatedAt: 5, detail: [], filters: [] });
  });

  it("the store's addWorksheet creates sheets in story style", async () => {
    const { useWorkspace } = await import("@/lib/store/workspace");
    const { emptyProject } = await import("@/lib/model/schema");
    useWorkspace.getState().setProject(emptyProject("Test", "local"));
    const id = useWorkspace.getState().addWorksheet({ datasetId: "d1" });
    const id2 = useWorkspace.getState().addWorksheet({ datasetId: "d1", format: ws({}).format });
    const sheets = useWorkspace.getState().project!.worksheets;
    expect(sheets.find((w) => w.id === id)!.format.story).toBe(true);
    expect(sheets.find((w) => w.id === id2)!.format.story).toBe(true);
    useWorkspace.getState().setProject(null);
  });
});

describe("legends never lie", () => {
  it("no legend maps two series to the same color, in any chart, focus or not", async () => {
    const seven = ["Sa", "Sb", "Sc", "Sd", "Se", "Sf", "Sg"];
    const cases = [
      ...Object.values(CASES),
      { w: CASES.scatter!.w, values: CASES.scatter!.values },
      { w: CASES.lineSplit!.w, values: lineRows(seven) },
      { w: CASES.stacked!.w, values: stackRows(seven) },
    ];
    for (const c of cases)
      for (const f of [{ story: true } as Partial<Worksheet["format"]>, { story: true, focus: ["Dream", "Sb", "Zanzibarite"] }, { story: false }]) {
        const b = await built(ws({ ...c.w, format: f }), c.values);
        for (const l of layers(b.spec)) {
          const color = (l.encoding as Enc | undefined)?.color;
          const scale = color?.scale as { range?: string[] } | undefined;
          if (!color || !scale?.range) continue;
          const domain = (scale as { domain: unknown[] }).domain;
          const focus = (f.focus ?? []).filter((x) => domain.includes(x));
          // Every focused series is named somewhere: a legend entry or a direct label layer.
          // (A focused category on a single-series bar is already named by its axis label.)
          const labelled = layers(b.spec).some((x) => (x.mark as { type?: string })?.type === "text" && (x.encoding as Enc)?.text?.field === "__label");
          if (focus.length && !labelled && color.field === "c") {
            expect(color.legend, `${c.w.chart} ${JSON.stringify(f)}: focus must be named`).not.toBeNull();
            const listed = ((color.legend as { values?: unknown[] } | undefined)?.values ?? domain) as unknown[];
            for (const v of focus) expect(listed).toContain(v);
          }
          if (color.legend === null) continue;
          // Entries the legend shows never share a color.
          const shown = ((color.legend as { values?: unknown[] } | undefined)?.values ?? domain) as unknown[];
          const colors = shown.map((v) => scale.range![domain.indexOf(v)]);
          expect(new Set(colors).size, `${c.w.chart} ${JSON.stringify(f)}`).toBe(colors.length);
        }
      }
  });

  it("a scatter split with no focus keeps distinct grays and its legend", async () => {
    const b = await built(ws({ ...CASES.scatter!.w, format: { story: true } }), CASES.scatter!.values);
    expect((enc(b.spec).color!.scale as { range: string[] }).range).toEqual(grayRamp(2));
    expect(enc(b.spec).color!.legend).not.toBeNull();
  });
});

describe("UI input stays inside the manifest schema", () => {
  it("toggling focus never passes MAX_FOCUS, and the result parses", () => {
    let focus: (string | null)[] | undefined;
    for (let i = 0; i < MAX_FOCUS + 5; i++) focus = toggleFocus(focus, `v${i}`, MAX_FOCUS);
    expect(focus).toHaveLength(MAX_FOCUS);
    expect(() => ChartFormat.parse({ ...ws({}).format, focus })).not.toThrow();
    expect(toggleFocus(focus, "v0", MAX_FOCUS)).toHaveLength(MAX_FOCUS - 1);
    expect(toggleFocus<string | number>([3], "3", MAX_FOCUS)).toEqual([]);
  });

  it("brief inputs are capped at the schema's lengths", async () => {
    for (const [k, n] of Object.entries(BRIEF_LIMITS)) {
      expect(() => StoryBrief.parse({ [k]: "x".repeat(n) })).not.toThrow();
      expect(() => StoryBrief.parse({ [k]: "x".repeat(n + 1) })).toThrow();
    }
    const fs = await import("node:fs");
    const view = fs.readFileSync(new URL("../../components/workspace/story-view.tsx", import.meta.url), "utf8");
    expect(view).toContain("maxLength={BRIEF_LIMITS[b.key]}");
  });

  it("value order reads large integers that arrive as text", () => {
    expect(byTotal([{ x: "a", y: "10" }, { x: "b", y: "90071992547409930" }, { x: "c", y: 5 }])).toEqual(["b", "a", "c"]);
  });
});

describe("rendering leaves the caller's rows alone", () => {
  it("rows pinned in a story point stay plain data after Vega renders them, so the project still saves", async () => {
    const values = BARS.map((r) => ({ ...r }));
    for (const story of [true, false]) {
      const b = await built(ws({ ...CASES.bar!.w, format: { story } }), values);
      const view = new vega.View(vega.parse(compile({ ...b.spec, width: 400, height: 300, autosize: undefined } as never).spec, undefined, { ast: true }), { renderer: "none" });
      view.data("table", b.values);
      await view.runAsync();
      expect(values.every((v) => Object.getOwnPropertySymbols(v).length === 0), `story ${story}`).toBe(true);
    }
  });
});

describe("x-axis labels", () => {
  it("six long category names are angled so they don't collide; six of 11 characters stay level", async () => {
    const { labelsAngled } = await import("./values");
    const six = (n: number) => Array.from({ length: 6 }, (_, i) => ({ x: `${String.fromCharCode(65 + i)}`.padEnd(n, "x"), y: i }));
    expect(labelsAngled(six(13))).toBe(true);
    expect(labelsAngled(six(11))).toBe(false);
    expect(labelsAngled(six(13).slice(0, 3))).toBe(false);
  });
});
