// Story check (PRD §7.9): every rule fires and stays quiet when it should, the score follows the
// formula, results are deterministic, and no message ever carries data (PRD §4, §8, §11 gate).
import { describe, expect, it } from "vitest";
import { compileChart } from "@/lib/query/chart";
import type { StoryBrief, Worksheet } from "@/lib/model/schema";
import { BARS, CASES, cols, lineRows, ref, stackRows, ws, type WsInput } from "@/tests/helpers/story";
import { checkChart, checkStory, ENGINE_VERSION, headlineKind, LIMITS, namesOnly, PENALTY, RULES, scoreOf, sentences, type Finding, type RuleId } from "./check";
import { defaultTitle } from "./index";

const TAKEAWAY = "Heavier penguins come from one island";
const rules = (fs: Finding[]) => fs.map((f) => f.rule);
const chart = (w: WsInput, values: Record<string, unknown>[], dt?: string) => checkChart({ worksheet: ws(w), values, defaultTitle: dt });
const good = (o: Partial<Worksheet["format"]> = {}) => ({ title: TAKEAWAY, story: true, focus: ["Plinthwick"], ...o });
const brief: StoryBrief = { audience: "The field station board", action: "Approve the survey budget", mainPoint: "One colony is gaining weight while the others hold steady, so the survey should focus there." };

describe("headlines", () => {
  it.each([
    ["", "missing"],
    ["   ", "missing"],
    ["Average mass by species", "default"],
    ["Mass", "descriptive"],
    ["Revenue by region", "descriptive"],
    ["Flipper length vs body mass", "descriptive"],
    ["Penguin weights", "descriptive"],
    ["Sales fell in Q3", "takeaway"],
    ["Gentoo penguins are the heaviest species", "takeaway"],
    ["Dream penguins weigh 20% more than the rest", "takeaway"],
    ["Heavier penguins come from one island", "takeaway"],
    ["Revenue over time", "descriptive"],
    ["Sum of revenue over time", "descriptive"],
    ["Mass over flipper length", "descriptive"],
    ["Monthly revenue trend", "descriptive"],
    ["Revenue fell in March after two flat quarters", "takeaway"],
    ["Revenue by region in 2023", "descriptive"],
    ["2023", "descriptive"],
    ["Biscoe leads", "takeaway"],
    ["Revenue up 20% in 2023", "takeaway"],
    ["Data is shown", "descriptive"],
    ["Here is the revenue", "descriptive"],
    ["Sales Q3 2023", "descriptive"],
    ["Revenue is flat", "takeaway"],
    ["Margin rose 3 points in Q3", "takeaway"],
  ])("%j is %s", (title, kind) => {
    expect(headlineKind(title, "Average mass by species", ["mass", "species", "revenue", "flipper_length", "region"])).toBe(kind);
  });

  it("every compiler default title counts as names only", () => {
    for (const c of Object.values(CASES)) {
      const w = ws(c.w);
      const q = compileChart({ worksheet: w, datasetSql: "SELECT 1", columns: cols, calcFields: [] });
      expect(namesOnly(q.labels.title, [...cols.map((x) => x.name), q.labels.xTitle, q.labels.yTitle])).toBe(true);
    }
  });
});

describe("chart rules", () => {
  it("a chart that follows the method scores 100", () => {
    const r = chart({ chart: "bar", x: ref("species"), y: ref("mass", "avg"), format: good() }, BARS);
    expect(r).toEqual({ engineVersion: ENGINE_VERSION, score: 100, findings: [] });
  });

  it("title.takeaway: high when default or missing, medium when it only names fields", () => {
    const w = { chart: "bar" as const, x: ref("species"), y: ref("mass", "avg") };
    const dt = defaultTitle({ worksheet: ws(w), datasetSql: "SELECT 1", columns: cols, calcFields: [] });
    expect(dt).toBe("Average mass by species");
    expect(chart({ ...w, format: good({ title: undefined }) }, BARS, dt).findings).toEqual([expect.objectContaining({ rule: "title.takeaway", severity: "high", target: { kind: "worksheet", id: "w" } })]);
    expect(chart({ ...w, format: good({ title: "Average mass by species" }) }, BARS, dt).findings[0]).toMatchObject({ rule: "title.takeaway", severity: "high" });
    expect(chart({ ...w, format: good({ title: "Penguin weights" }) }, BARS, dt).findings[0]).toMatchObject({ rule: "title.takeaway", severity: "medium" });
    expect(rules(chart({ ...w, format: good() }, BARS, dt).findings)).not.toContain("title.takeaway");
    expect(rules(chart({ chart: "table", x: ref("species"), format: good({ title: undefined }) }, BARS).findings)).not.toContain("title.takeaway");
  });

  it("focus.none: bars with several categories and no focus; not for one bar, histograms or single lines", () => {
    expect(rules(chart({ chart: "bar", x: ref("species"), format: good({ focus: [] }) }, BARS).findings)).toEqual(["focus.none"]);
    expect(rules(chart({ chart: "bar", x: ref("species"), format: good({ focus: [] }) }, BARS.slice(0, 1)).findings)).toEqual([]);
    expect(rules(chart({ ...CASES.histogram!.w, format: good({ focus: [] }) }, CASES.histogram!.values).findings)).toEqual([]);
    expect(rules(chart({ ...CASES.line!.w, format: good({ focus: [] }) }, CASES.line!.values).findings)).toEqual([]);
    expect(rules(chart({ ...CASES.lineSplit!.w, format: good({ focus: [] }) }, lineRows(["Biscoe", "Dream"])).findings)).toEqual(["focus.none"]);
  });

  it("color.too_many: more than five series and no focus; replaces focus.none", () => {
    const six = lineRows(["Sa", "Sb", "Sc", "Sd", "Se", "Sf"]);
    expect(rules(chart({ ...CASES.lineSplit!.w, format: good({ focus: [] }) }, six).findings)).toEqual(["color.too_many"]);
    expect(rules(chart({ ...CASES.lineSplit!.w, format: good({ focus: ["Sa"] }) }, six).findings)).toEqual([]);
    expect(rules(chart({ ...CASES.lineSplit!.w, format: good({ focus: [] }) }, six.filter((r) => r.c !== "Sf")).findings)).toEqual(["focus.none"]);
  });

  it("clutter.style_off: whenever story style is off, except tables", () => {
    expect(chart({ chart: "bar", x: ref("species"), format: good({ story: false, focus: ["Zanzibarite"] }) }, BARS.slice(0, 3)).findings).toEqual([expect.objectContaining({ rule: "clutter.style_off", severity: "medium" })]);
    expect(rules(chart({ chart: "bar", x: ref("species"), format: good({ story: undefined, focus: ["Zanzibarite"] }) }, BARS.slice(0, 3)).findings)).toEqual(["clutter.style_off"]);
    expect(rules(chart({ chart: "table", x: ref("species"), format: good({ story: false }) }, BARS).findings)).toEqual([]);
  });

  it("sort.unsorted: more than four unsorted category bars with story style off", () => {
    const off = (o: Partial<Worksheet["format"]>, v: Record<string, unknown>[] = BARS) => rules(chart({ chart: "bar", x: ref("species"), format: good({ story: false, ...o }) }, v).findings);
    expect(off({})).toContain("sort.unsorted");
    expect(off({ sort: "desc" })).not.toContain("sort.unsorted");
    expect(off({}, BARS.slice(0, 4))).not.toContain("sort.unsorted");
    expect(off({}, [1, 2, 3, 4, 5].map((x) => ({ x, y: x })))).not.toContain("sort.unsorted");
    expect(rules(chart({ chart: "bar", x: ref("species"), format: good() }, BARS).findings)).not.toContain("sort.unsorted");
  });

  it("type.stacked_many: more than three stacked segments", () => {
    const w = CASES.stacked!.w;
    expect(rules(chart({ ...w, format: good({ focus: ["Biscoe"] }) }, stackRows(["Biscoe", "Dream", "Torgersen", "Cuverville"])).findings)).toEqual(["type.stacked_many"]);
    expect(rules(chart({ ...w, format: good({ focus: ["Biscoe"] }) }, stackRows(["Biscoe", "Dream", "Torgersen"])).findings)).toEqual([]);
    expect(rules(chart({ ...CASES.area!.w, format: good({ focus: ["Sa"] }) }, lineRows(["Sa", "Sb", "Sc", "Sd"])).findings)).toEqual(["type.stacked_many"]);
  });

  it("type.order_implied: a line over unordered categories is high severity", () => {
    const r = chart({ chart: "line", x: ref("species"), y: ref("mass", "avg"), format: good() }, BARS);
    expect(r.findings).toEqual([expect.objectContaining({ rule: "type.order_implied", severity: "high" })]);
    expect(rules(chart({ ...CASES.line!.w, format: good() }, CASES.line!.values).findings)).toEqual([]);
    expect(rules(chart({ chart: "line", x: ref("flipper"), y: ref("mass", "avg"), format: good() }, [{ x: 1, y: 2 }, { x: 3, y: 4 }]).findings)).toEqual([]);
  });

  it("labels.angled: same threshold the renderer uses to angle labels", () => {
    const long = BARS.map((r, i) => ({ ...r, x: `${r.x} Research Station ${String.fromCharCode(65 + i)}` })).concat({ x: "Extra Long Category Name", y: 1 });
    expect(chart({ chart: "bar", x: ref("species"), format: good({ focus: [long[0]!.x] }) }, long).findings).toEqual([expect.objectContaining({ rule: "labels.angled", severity: "low" })]);
    expect(rules(chart({ chart: "bar", x: ref("species"), format: good() }, BARS).findings)).not.toContain("labels.angled");
  });

  it("score is 100 − 15·high − 8·medium − 3·low, floored at zero", () => {
    const r = chart({ chart: "line", x: ref("species"), y: ref("mass", "avg"), color: ref("island"), format: { story: false } }, stackRows(["Sa", "Sb", "Sc", "Sd", "Se", "Sf"]));
    const n = (s: string) => r.findings.filter((f) => f.severity === s).length;
    expect(r.score).toBe(Math.max(0, 100 - 15 * n("high") - 8 * n("medium") - 3 * n("low")));
    expect(scoreOf(Array.from({ length: 9 }, () => ({ rule: "focus.none" as RuleId, severity: "high" as const, message: "", fix: "", target: { kind: "story" as const } })))).toBe(0);
  });

  it("is deterministic and doesn't mutate its input", () => {
    const w = ws({ ...CASES.lineSplit!.w, format: { story: false } });
    const values = lineRows(["Sa", "Sb", "Sc", "Sd", "Se", "Sf"]);
    const before = structuredClone({ w, values });
    expect(checkChart({ worksheet: w, values })).toEqual(checkChart({ worksheet: w, values }));
    expect({ w, values }).toEqual(before);
  });
});

describe("story rules", () => {
  const point = (id: string, title: string) => ({ id, title, worksheetId: "w" });

  it("a complete story with takeaway headlines scores 100", () => {
    expect(checkStory({ brief, points: [point("p1", TAKEAWAY), point("p2", "The other islands held steady for three years")] })).toEqual({ engineVersion: ENGINE_VERSION, score: 100, findings: [] });
  });

  it("brief.missing: one high finding per empty field, each pointing at its field", () => {
    const r = checkStory({ brief: { ...brief, audience: "", mainPoint: "  " }, points: [point("p1", TAKEAWAY)] });
    expect(r.findings.map((f) => [f.rule, f.severity, f.target])).toEqual([
      ["brief.missing", "high", { kind: "brief", field: "audience" }],
      ["brief.missing", "high", { kind: "brief", field: "mainPoint" }],
    ]);
    expect(r.findings[1]!.message).toMatch(/the main point/);
  });

  it("brief.long: over two sentences or forty words", () => {
    expect(rules(checkStory({ brief: { ...brief, mainPoint: "One. Two. Three." }, points: [point("p1", TAKEAWAY)] }).findings)).toEqual(["brief.long"]);
    expect(rules(checkStory({ brief: { ...brief, mainPoint: Array.from({ length: 41 }, () => "word").join(" ") }, points: [point("p1", TAKEAWAY)] }).findings)).toEqual(["brief.long"]);
    expect(sentences(brief.mainPoint)).toBe(1);
  });

  it("story.headlines flags empty, default and field-only headlines per point", () => {
    const d = { defaultTitle: "Average mass by species", fields: ["mass", "species", "island"] };
    const r = checkStory({ brief, points: [{ ...point("p1", ""), ...d }, { ...point("p2", "Average mass by species"), ...d }, { ...point("p3", "Mass by island over time"), ...d }, { ...point("p4", TAKEAWAY), ...d }] });
    expect(r.findings.map((f) => [f.rule, f.target])).toEqual([1, 2, 3].map((i) => ["story.headlines", { kind: "point", id: `p${i}` }]));
  });

  it("story.length: none is high, more than ten is medium", () => {
    expect(checkStory({ brief, points: [] }).findings).toEqual([expect.objectContaining({ rule: "story.length", severity: "high" })]);
    expect(checkStory({ brief, points: Array.from({ length: 11 }, (_, i) => point(`p${i}`, TAKEAWAY)) }).findings).toEqual([expect.objectContaining({ rule: "story.length", severity: "medium" })]);
  });
});

describe("messages never carry data (PRD §4, §8, §11 gate)", () => {
  it("no digits, category values or measures appear in any message or fix", () => {
    const all: Finding[] = [];
    const formats: Partial<Worksheet["format"]>[] = [{}, { story: false }, { title: "Penguin weights" }, { story: true, focus: [] }];
    const extra = {
      tall: { w: { chart: "line" as const, x: ref("species"), y: ref("mass", "avg"), color: ref("island") }, values: stackRows(["Sa", "Sb", "Sc", "Sd", "Se", "Sf"]) },
      stack4: { w: CASES.stacked!.w, values: stackRows(["Biscoe", "Dream", "Torgersen", "Cuverville"]) },
      longLabels: { w: CASES.bar!.w, values: BARS.map((r) => ({ ...r, x: `${r.x} Research Station` })).concat({ x: "Extra Long Category Name", y: 1 }) },
    };
    for (const c of [...Object.values(CASES), ...Object.values(extra)])
      for (const f of formats) {
        const w = ws({ ...c.w, format: f });
        const dt = defaultTitle({ worksheet: w, datasetSql: "SELECT 1", columns: cols, calcFields: [] });
        all.push(...checkChart({ worksheet: w, values: c.values, defaultTitle: dt }).findings);
      }
    all.push(...checkStory({ brief: { audience: "", action: "", mainPoint: "Zanzibarite. Quokkalith. Marmoset Isle." }, points: [{ id: "p", title: "", worksheetId: "w" }] }).findings);
    all.push(...checkStory({ brief, points: [] }).findings);
    expect(new Set(rules(all)).size).toBe(12);

    const data = new Set<string>();
    for (const c of Object.values({ ...CASES, ...extra }))
      for (const row of c.values) for (const v of Object.values(row)) if (v !== null && v !== undefined && typeof v !== "number") data.add(String(v));
    const numbers = Object.values({ ...CASES, ...extra }).flatMap((c) => c.values.flatMap((r) => Object.values(r).filter((v): v is number => typeof v === "number")));
    for (const f of all) {
      const text = `${f.message} ${f.fix}`;
      expect(text).not.toMatch(/\d/);
      // No claims about the data: no causal, trend or ranking words aimed at it.
      expect(text).not.toMatch(/\b(because|caused?|due to|increase[sd]?|decrease[sd]?|grew|fell|trend(s|ing)?|significant(ly)?|correlat\w*|outperform\w*|is the (highest|lowest|largest|smallest))\b/i);
      for (const n of numbers) for (const shown of [String(n), n.toLocaleString("en-US"), n.toFixed(0)]) if (shown.length > 1) expect(text).not.toContain(shown);
      for (const v of data) if (v.length > 2) expect(text).not.toContain(v);
    }
  });

  it("chart compile labels feed defaultTitle without throwing on incomplete sheets", () => {
    expect(defaultTitle({ worksheet: ws({ chart: "scatter", x: ref("flipper") }), datasetSql: "SELECT 1", columns: cols, calcFields: [] })).toBeUndefined();
    expect(compileChart({ worksheet: ws(CASES.bar!.w), datasetSql: "SELECT 1", columns: cols, calcFields: [] }).labels.title).toBe("Average mass by species");
  });
});

describe("focus", () => {
  const nums = [3, 1, 2, 4].map((x) => ({ x, y: x * 10.5 }));
  it("numeric categories can be focused; values compare as text", () => {
    expect(rules(chart({ chart: "bar", x: ref("flipper"), format: good({ focus: [] }) }, nums).findings)).toEqual(["focus.none"]);
    expect(rules(chart({ chart: "bar", x: ref("flipper"), format: good({ focus: [3] }) }, nums).findings)).toEqual([]);
    expect(rules(chart({ chart: "bar", x: ref("flipper"), format: good({ focus: ["3"] }) }, nums).findings)).toEqual([]);
  });

  it("a focus no longer on the chart is reported as stale", () => {
    const r = chart({ chart: "bar", x: ref("species"), format: good({ focus: ["Gone Island"] }) }, BARS);
    expect(r.findings).toEqual([expect.objectContaining({ rule: "focus.none" })]);
    expect(r.findings[0]!.message).toMatch(/isn't on the chart any more/);
  });

  it("date categories have no focus to set, so the rule stays quiet", () => {
    const days = ["2024-01-01", "2024-02-01", "2024-03-01"].map((x, i) => ({ x, y: i }));
    expect(rules(chart({ chart: "bar", x: { field: "day", agg: "none", timeUnit: "month" }, format: good({ focus: [] }) }, days).findings)).toEqual([]);
  });

  it("color.too_many only when that many colors are drawn", () => {
    const six = lineRows(["Sa", "Sb", "Sc", "Sd", "Se", "Sf"]);
    const four = lineRows(["Sa", "Sb", "Sc", "Sd"]);
    const on = (v: Record<string, unknown>[], o: Partial<Worksheet["format"]> = {}) => chart({ ...CASES.lineSplit!.w, format: good({ focus: [], ...o }) }, v);
    expect(rules(on(six).findings)).toEqual(["color.too_many"]);
    expect(on(six).findings[0]!.message).toMatch(/own shade/);
    expect(rules(on(four).findings)).toEqual(["focus.none"]);
    expect(rules(on(six, { story: false }).findings)).toEqual(["color.too_many", "clutter.style_off"]);
    expect(on(six, { story: false }).findings[0]!.message).toMatch(/own color/);
  });
});

describe("engine contract", () => {
  it("rules, severities, penalties and limits are pinned to the engine version (bump ENGINE_VERSION to change them)", () => {
    expect({ ENGINE_VERSION, RULES, PENALTY, LIMITS }).toEqual({
      ENGINE_VERSION: "1",
      RULES: {
        "title.takeaway": { appliesTo: "chart", severity: "high" },
        "focus.none": { appliesTo: "chart", severity: "medium" },
        "color.too_many": { appliesTo: "chart", severity: "medium" },
        "clutter.style_off": { appliesTo: "chart", severity: "medium" },
        "sort.unsorted": { appliesTo: "chart", severity: "medium" },
        "type.stacked_many": { appliesTo: "chart", severity: "medium" },
        "type.order_implied": { appliesTo: "chart", severity: "high" },
        "labels.angled": { appliesTo: "chart", severity: "low" },
        "brief.missing": { appliesTo: "story", severity: "high" },
        "brief.long": { appliesTo: "story", severity: "medium" },
        "story.headlines": { appliesTo: "story", severity: "medium" },
        "story.length": { appliesTo: "story", severity: "high" },
      },
      PENALTY: { high: 15, medium: 8, low: 3 },
      LIMITS: { colors: 5, unsortedBars: 4, stackedSegments: 3, mainPointSentences: 2, mainPointWords: 40, storyPoints: 10 },
    });
  });

  it("lib/story is pure (PRD §9): no React, DOM, network, clock, randomness or chart runtime", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const dir = path.resolve(import.meta.dirname);
    const allowed = new Set(["@/lib/model/schema", "@/lib/design/tokens", "@/lib/chart/theme", "@/lib/query/chart", "./style", "./check", "./values"]);
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".ts") && !x.endsWith(".test.ts"))) {
      const src = fs.readFileSync(path.join(dir, f), "utf8");
      for (const m of src.matchAll(/from\s+"([^"]+)"/g)) expect(allowed, `${f} imports ${m[1]}`).toContain(m[1]);
      expect(src, f).not.toMatch(/\bfetch\(|XMLHttpRequest|\bwindow\.|\bdocument\.|localStorage|Date\.now|new Date\(\)|Math\.random|\bcrypto\./);
    }
    // theme.ts is imported for its font constant only; it must stay free of runtime imports too.
    const theme = fs.readFileSync(path.resolve(dir, "../chart/theme.ts"), "utf8");
    expect([...theme.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1])).toEqual(["@/lib/design/tokens"]);
  });
});
