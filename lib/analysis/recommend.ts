// Chart recommendations with reasons (PRD §7.5, §8). Rule-based and deterministic: each
// suggestion says why it fits, in terms a statistics student can check.
import { humaniseLabel } from "@/lib/query/display-name";
import type { ChartType, Column, FieldRef } from "@/lib/model/schema";
import { isNumeric, isTemporal } from "@/lib/query/types";

export interface Recommendation {
  chart: ChartType;
  x?: FieldRef;
  y?: FieldRef;
  color?: FieldRef;
  title: string;
  reason: string;
}

const ref = (field: string, agg: FieldRef["agg"] = "none", timeUnit: FieldRef["timeUnit"] = "none"): FieldRef => ({ field, agg, timeUnit });

export interface FieldInfo extends Pick<Column, "name" | "type"> {
  distinct?: number;
}

export function recommend(fields: FieldInfo[]): Recommendation[] {
  const nums = fields.filter((f) => isNumeric(f) && !/(^|_)(id|year|zip|code)$/i.test(f.name));
  const dates = fields.filter((f) => isTemporal(f));
  const cats = fields.filter((f) => f.type === "VARCHAR" || f.type === "BOOLEAN" || (isNumeric(f) && f.distinct !== undefined && f.distinct <= 12 && /year|grade|level|rating/i.test(f.name)));
  const smallCats = cats.filter((c) => c.distinct === undefined || (c.distinct >= 2 && c.distinct <= 30));
  const out: Recommendation[] = [];
  const n0 = nums[0];
  const n1 = nums[1];
  const c0 = smallCats[0];
  const c1 = smallCats[1];
  const d0 = dates[0];

  if (c0 && n0)
    out.push({
      chart: "bar",
      x: ref(c0.name),
      y: ref(n0.name, "avg"),
      title: `Average ${n0.name} by ${c0.name}`,
      reason: `Compares one number across ${c0.distinct !== undefined ? `about ${c0.distinct}` : "a few"} groups. Bars start at zero, so their lengths compare fairly.`,
    });
  if (n0)
    out.push({ chart: "histogram", x: ref(n0.name), title: `Distribution of ${n0.name}`, reason: "Shows how values of one number are spread out: where most fall, the range, and any skew or gaps." });
  if (c0 && n0)
    out.push({
      chart: "boxplot",
      x: ref(c0.name),
      y: ref(n0.name),
      title: `Spread of ${n0.name} by ${c0.name}`,
      reason: "Compares the median and spread of each group, not just its average, and marks outliers.",
    });
  if (n0 && n1)
    out.push({
      chart: "scatter",
      x: ref(n0.name),
      y: ref(n1.name),
      color: c0 ? ref(c0.name) : undefined,
      title: `${n1.name} vs ${n0.name}`,
      reason: "Shows whether two numbers move together. Each dot is one row, so you see the pattern and the exceptions.",
    });
  if (d0)
    out.push({
      chart: "line",
      x: ref(d0.name, "none", "month"),
      y: n0 ? ref(n0.name, "sum") : undefined,
      title: n0 ? `${n0.name} over time` : `Rows over time`,
      reason: "A line connects values in time order, so rises, falls and seasonality are easy to follow.",
    });
  if (c0)
    out.push({ chart: "bar", x: ref(c0.name), y: undefined, title: `Rows by ${c0.name}`, reason: "Counts how many rows fall in each group. A good first check before comparing averages." });
  if (c0 && c1)
    out.push({
      chart: "heatmap",
      x: ref(c0.name),
      y: ref(c1.name),
      title: `${c0.name} × ${c1.name}`,
      reason: "Counts rows for every combination of two categories, so you can spot which pairs are common or missing.",
    });
  // Same plain names the chart itself will show ("Average hours studied by major").
  const names = fields.map((f) => f.name);
  return out.slice(0, 6).map((r) => ({ ...r, title: humaniseLabel(r.title, names) }));
}

/** Reasons a chart type does or doesn't suit the current shelves. Shown when the user picks a type. */
export function suitability(chart: ChartType, x: Column | undefined, y: Column | undefined): string | null {
  const num = (c?: Column) => !!c && isNumeric(c);
  const time = (c?: Column) => !!c && isTemporal(c);
  switch (chart) {
    case "line":
    case "area":
      return x && !time(x) && !num(x) ? "Lines imply order between points. For categories without an order, bars are usually clearer." : null;
    case "scatter":
      return x && y && !(num(x) && num(y)) ? "A scatter plot needs a number on both axes." : null;
    case "histogram":
      return x && !num(x) ? "A histogram needs a number. For categories, use a bar chart of counts." : null;
    case "boxplot":
      return y && !num(y) ? "A box plot summarizes a number. Put a number on Rows." : null;
    default:
      return null;
  }
}
