// Story check (PRD §7.9): scores a chart or a story against the story method and explains each finding.
// Pure and deterministic: no React, DOM, network, clock or model calls, so the app, server and MCP server share it.
// Findings critique form only. Messages are fixed templates that may name the chart's own fields, never data
// values, categories or claims about the data (PRD §4, §8, §11 gate), so the author always writes the point.
import type { ChartType, StoryBrief, StoryPoint, Worksheet } from "@/lib/model/schema";
import { allDates, allNumbers, firstSeen, focusable, isCategory, labelsAngled, liveFocus, type Row } from "./values";

/** Bump when a rule, threshold, severity or penalty changes, so a stored score can be reproduced (PRD §7.9). */
export const ENGINE_VERSION = "1";

export type Severity = "high" | "medium" | "low";
export const PENALTY: Record<Severity, number> = { high: 15, medium: 8, low: 3 };

/** The §7.9 rule table: one place for ids, scope and default severity. */
export const RULES = {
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
} as const satisfies Record<string, { appliesTo: "chart" | "story"; severity: Severity }>;
export type RuleId = keyof typeof RULES;

/** The thresholds the rules use. Changing one is a new ENGINE_VERSION. */
export const LIMITS = { colors: 5, unsortedBars: 4, stackedSegments: 3, mainPointSentences: 2, mainPointWords: 40, storyPoints: 10 } as const;

export type Target =
  | { kind: "worksheet"; id: string }
  | { kind: "brief"; field: keyof StoryBrief }
  | { kind: "point"; id: string }
  | { kind: "story" };

export interface Finding {
  rule: RuleId;
  severity: Severity;
  /** Why this matters, in plain language. Names the chart's own fields at most; never data. */
  message: string;
  /** What the author can do. A form change, never content. */
  fix: string;
  target: Target;
}

export interface CheckResult {
  engineVersion: string;
  score: number;
  findings: Finding[];
}

export function scoreOf(findings: Finding[]): number {
  return Math.max(0, 100 - findings.reduce((a, f) => a + PENALTY[f.severity], 0));
}

const result = (findings: Finding[]): CheckResult => ({ engineVersion: ENGINE_VERSION, score: scoreOf(findings), findings });

// ---------- headlines ----------

/** Words that only describe what is plotted. A headline made of these and field names states no point. */
const FORM_WORDS = new Set(
  "a an the and or of by for per each in on over across to with vs versus sum total totals average avg mean median minimum maximum min max count counts distinct number numbers rows row distribution distributions quartiles quartile binned bins range ranges spread share year years yearly quarter quarters quarterly month months monthly week weeks weekly day days daily date dates time trend trends chart graph plot breakdown comparison overview summary data values value".split(" "),
);
/** Words that make a statement: what happened, how things compare. Ambiguous words (over, up, per) are left out. */
const STATEMENT =
  /\b(is|are|was|were|has|have|had|will|did|does|can|could|should|must|rose|rise|rises|fell|fall|falls|grew|grow|grows|drop(s|ped)?|doubl(e|es|ed)|tripl(e|es|ed)|halv(e|es|ed)|lead(s)?|led|lag(s|ged)?|trail(s|ed)?|beat(s)?|outpac(e|es|ed)|overtak(e|es|en)|overtook|increas(e|es|ed)|decreas(e|es|ed)|declin(e|es|ed)|improv(e|es|ed)|worsen(s|ed)?|remain(s|ed)?|stay(s|ed)?|peak(s|ed)?|spik(e|es|ed)|climb(s|ed)?|slip(s|ped)?|surg(e|es|ed)|stall(s|ed)?|recover(s|ed)?|need(s|ed)?|cost(s)?|make(s)?|made|drive(s)?|drove|com(e|es|ing)|came|go(es)?|went|get(s)?|got|gain(s|ed)?|los(e|es|t)|win(s)?|won|hold(s)?|held|reach(es|ed)?|miss(es|ed)?|vari(es|ed)|differ(s|ed)?|depend(s|ed)?|dominat(e|es|ed)|outnumber(s|ed)?|explain(s|ed)?|predict(s|ed)?|matter(s|ed)?|more|less|fewer|higher|lower|bigger|smaller|larger|heavier|lighter|faster|slower|older|younger|newer|cheaper|stronger|weaker|longer|shorter|wider|greater|better|worse|most|least|best|worst|highest|lowest|biggest|smallest|largest|heaviest|lightest|fastest|slowest|oldest|youngest|strongest|weakest|longest|shortest|greatest|than|only|twice|nearly|almost|ahead|behind)\b/i;
/** Words that fill a sentence without saying anything about the data. */
const FILLER = new Set("is are was were be been being here there this these that it its shown show shows showing below above see".split(" "));
/** Tokens that only scope a title in time: years, bare numbers, quarters, halves, fiscal years, months. */
const SCOPE = /^(\d+|q[1-4]|h[12]|fy\d*|jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?)$/;
/** A number that states an amount or a change, not a date: 20%, $4M, 3x. */
const MEANINGFUL_NUMBER = /\d(\.\d+)?\s*(%|x\b|times\b|percent\b|points?\b|[kmb]\b)|[$€£]\s?\d/i;
const DESCRIPTIVE = /^(sum of|average|median|minimum|maximum|count of|distinct count of|number of|distribution of|rows of|rows by|quartiles of|spread of)\b|\b(by|vs\.?|versus|over time|×)\b/i;

const words = (s: string) =>
  s
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** True when a headline is made only of the chart's field names and words that describe a plot ("Revenue over time"). */
export function namesOnly(title: string, fields: readonly string[]): boolean {
  const known = new Set(fields.flatMap(words));
  const t = words(title);
  return t.length > 0 && t.every((x) => known.has(x) || FORM_WORDS.has(x));
}

export type HeadlineKind = "missing" | "default" | "descriptive" | "takeaway";

/**
 * Classifies a headline. `defaultTitle` is the title Truefield generates for the chart, if known; `fields` are the
 * chart's field names and axis titles. A takeaway states something: it isn't only names, and it has a statement
 * word or a number, or enough words to say something.
 */
export function headlineKind(title: string | undefined | null, defaultTitle?: string, fields: readonly string[] = []): HeadlineKind {
  const t = (title ?? "").trim();
  if (!t) return "missing";
  if (defaultTitle && t.toLowerCase() === defaultTitle.trim().toLowerCase()) return "default";
  // Filler ("Here is", "is shown") and time scopes ("Q3", "2023") don't make a point; strip them, then test for names only.
  const core = words(t).filter((x) => !FILLER.has(x) && !SCOPE.test(x));
  if (!core.length || namesOnly(core.join(" "), fields)) return "descriptive";
  const n = words(t).length;
  if (STATEMENT.test(t) && n >= 2) return "takeaway";
  if (MEANINGFUL_NUMBER.test(t) && n >= 3) return "takeaway";
  if (n <= 4 || DESCRIPTIVE.test(t)) return "descriptive";
  return "takeaway";
}

// ---------- charts ----------

export interface ChartCheckInput {
  worksheet: Worksheet;
  /** Result rows the chart is drawn from (fields x, y, c as compiled). Used only for counts and types. */
  values?: Row[] | null;
  /** The title Truefield generates when the author types none. */
  defaultTitle?: string;
  /** Axis and legend titles as drawn, so a headline that repeats them counts as names. */
  axisTitles?: readonly (string | undefined)[];
}

/** Charts where one category or series can carry the point, so focus and color rules apply. */
export const FOCUSABLE: readonly ChartType[] = ["bar", "stacked_bar", "line", "area", "scatter"];

const shelfFields = (w: Worksheet) => [w.x, w.y, w.color, ...w.detail].filter(Boolean).map((r) => r!.field);

/** What the author can pick as the focus: series when the chart is split, else bar categories. */
export function focusChoices(w: Worksheet, values: Row[]): unknown[] {
  if (!FOCUSABLE.includes(w.chart)) return [];
  if (w.color) return values.some((v) => v.c !== undefined) ? firstSeen(values, "c").filter((v) => v !== null) : [];
  if ((w.chart === "bar" || w.chart === "stacked_bar") && focusable(values, "x")) return firstSeen(values, "x").filter((v) => v !== null);
  return [];
}

export function checkChart({ worksheet: w, values, defaultTitle, axisTitles = [] }: ChartCheckInput): CheckResult {
  const out: Finding[] = [];
  const target: Target = { kind: "worksheet", id: w.id };
  const add = (rule: RuleId, message: string, fix: string, severity: Severity = RULES[rule].severity) => out.push({ rule, severity, message, fix, target });
  const rows = values ?? [];
  const story = w.format.story === true;
  const choices = focusChoices(w, rows);
  const focus = liveFocus(w.format.focus, choices);
  const stale = (w.format.focus ?? []).length > 0 && focus.size === 0;
  const split = !!w.color && FOCUSABLE.includes(w.chart) && rows.some((r) => r.c !== undefined);
  const series = split ? firstSeen(rows, "c").length : 0;
  const categoryBars = (w.chart === "bar" || w.chart === "stacked_bar") && isCategory(rows, "x");

  if (w.chart !== "table") {
    const kind = headlineKind(w.format.title, defaultTitle, [...shelfFields(w), ...axisTitles.filter((t): t is string => !!t)]);
    if (kind === "missing" || kind === "default")
      add("title.takeaway", "The headline is the default title, which only names what is plotted. A chart makes a point when its headline says what the audience should take away.", "Write a headline that states the one thing this chart shows, in a full sentence.", "high");
    else if (kind === "descriptive")
      add("title.takeaway", "The headline names what is plotted but doesn't state a point, so the audience has to work out the takeaway on their own.", "Rewrite the headline as a statement of what the audience should notice.", "medium");
  }

  // Distinct colors actually drawn: the categorical palette with story style off; a gray ramp with it on, no focus and too many series.
  const colorsShown = split && focus.size === 0 && (!story || series > LIMITS.colors) ? series : 0;
  if (colorsShown > LIMITS.colors)
    add("color.too_many", `Each ${w.color!.field} gets its own ${story ? "shade" : "color"}. Past five, the eye can't hold the key and nothing stands out.`, `Pick the one or two ${w.color!.field} values that carry your point as the focus and let the rest go gray, or filter to fewer.`);
  else if (choices.length > 1 && focus.size === 0)
    add(
      "focus.none",
      stale ? "The focus you picked isn't on the chart any more, after a filter or a data change, so nothing is highlighted." : "Nothing is highlighted, so every mark competes for attention equally.",
      "Choose the value that carries your point as the focus. Story style grays everything else.",
    );

  if (!story && w.chart !== "table") add("clutter.style_off", "Story style is off, so gridlines, the legend and colors that carry no meaning stay on the chart and compete with the data.", "Turn on story style.");

  if (categoryBars && w.format.sort === "none" && !story && firstSeen(rows, "x").length > LIMITS.unsortedBars)
    add("sort.unsorted", "The bars are in alphabetical order, so the reader has to scan every bar to find the largest and smallest.", "Sort the bars by value, or turn on story style, which sorts them unless you chose an order.");

  if ((w.chart === "stacked_bar" || (w.chart === "area" && split)) && series > LIMITS.stackedSegments)
    add("type.stacked_many", "Only the bottom segment of a stack shares a baseline. With more than three segments the middle ones can't be compared.", `Show fewer ${w.color!.field} values, highlight one, or use side-by-side bars or separate lines.`);

  if ((w.chart === "line" || w.chart === "area") && rows.length > 0 && !allNumbers(rows, "x") && !allDates(rows, "x"))
    add("type.order_implied", "A line connects points in order, which implies the categories on the x axis have one. These don't.", "Use a bar chart for categories without a natural order.");

  if (categoryBars && labelsAngled(rows)) add("labels.angled", "The category labels are long or many, so they are drawn at an angle, which is slow to read.", "Put the category on Rows to get horizontal bars, or shorten the names.");

  return result(out);
}

// ---------- stories ----------

export interface StoryPointInput extends Pick<StoryPoint, "id" | "title" | "worksheetId"> {
  /** The chart's default title, when known (from the point's pinned result). */
  defaultTitle?: string;
  /** The chart's field names and axis titles, when known. */
  fields?: readonly string[];
}

export interface StoryCheckInput {
  brief: StoryBrief;
  points: StoryPointInput[];
}

const BRIEF_NAMES: Record<keyof StoryBrief, string> = { audience: "who the audience is", action: "what they need to know or do", mainPoint: "the main point" };

export function sentences(s: string): number {
  return s.split(/(?<=[.!?])\s+(?=\S)/).filter((x) => x.trim()).length;
}

export function checkStory({ brief, points }: StoryCheckInput): CheckResult {
  const out: Finding[] = [];
  for (const k of ["audience", "action", "mainPoint"] as const)
    if (!(brief[k] ?? "").trim())
      out.push({ rule: "brief.missing", severity: "high", message: `The brief doesn't say ${BRIEF_NAMES[k]}. Without it there's no way to judge what belongs in the story.`, fix: "Fill it in, in your own words, before arranging charts.", target: { kind: "brief", field: k } });

  const main = (brief.mainPoint ?? "").trim();
  if (main && (sentences(main) > LIMITS.mainPointSentences || words(main).length > LIMITS.mainPointWords))
    out.push({ rule: "brief.long", severity: "medium", message: "The main point runs long. If it doesn't fit in one or two sentences, the story probably has more than one point.", fix: "Cut the main point to one sentence that states your view and what's at stake.", target: { kind: "brief", field: "mainPoint" } });

  if (points.length === 0) out.push({ rule: "story.length", severity: "high", message: "The story has no points yet.", fix: "Add the charts that support your main point, in the order you'll present them.", target: { kind: "story" } });
  else if (points.length > LIMITS.storyPoints)
    out.push({ rule: "story.length", severity: "medium", message: "More than ten points for one main point usually means some charts don't serve it.", fix: "Keep the points the main point needs; move the rest to an appendix.", target: { kind: "story" } });

  for (const p of points) {
    const kind = headlineKind(p.title, p.defaultTitle, p.fields);
    if (kind !== "takeaway")
      out.push({
        rule: "story.headlines",
        severity: "medium",
        message: kind === "missing" ? "This point has no headline. Read in order, the headlines should tell the story on their own." : "This headline names what is plotted rather than the point it makes, so the read-through of headlines doesn't tell the story.",
        fix: "Write the headline as the takeaway of this point, in a full sentence.",
        target: { kind: "point", id: p.id },
      });
  }
  return result(out);
}
