// "What this chart shows / can't tell you" — templated, deterministic explanations (decision D2).
// Describes the encoding and its limits. Never states findings or conclusions about the data (PRD §4, §8).
import type { Worksheet } from "@/lib/model/schema";
import { aggLabel, OUTLIER_CAP } from "@/lib/query/chart";
import { displayName, humaniseLabel } from "@/lib/query/display-name";

export interface Explanation {
  shows: string[];
  cannot: string[];
  checks: string[];
}

const aggWord: Record<string, string> = { sum: "total", avg: "average", median: "median", min: "smallest", max: "largest", count: "count", count_distinct: "number of different values", none: "value" };

export function explain(w: Worksheet): Explanation {
  // Plain names, matching the chart's own titles ("hours studied", not hours_studied).
  const x = w.x ? displayName(w.x.field) : undefined;
  const y = w.y ? displayName(w.y.field) : undefined;
  const color = w.color ? displayName(w.color.field) : undefined;
  const measure = w.y ? humaniseLabel(aggLabel(w.y), [w.y.field]).toLowerCase() : "the number of rows";
  const shows: string[] = [];
  const cannot: string[] = [];
  const checks: string[] = [];
  const colorNote = color ? `Color splits each mark by ${color}.` : null;

  switch (w.chart) {
    case "bar":
    case "stacked_bar":
      shows.push(`Each bar is the ${w.y ? aggWord[w.y.agg] ?? "value" : "count of rows"}${y ? ` of ${y}` : ""} for one ${x ?? "group"}.`);
      if (w.chart === "stacked_bar") shows.push(`Segments stack to the group total; only the bottom segment shares a common baseline, so compare middle segments with care.`);
      else shows.push("Bars start at zero, so lengths can be compared directly.");
      if (colorNote) shows.push(colorNote);
      cannot.push(w.y && w.y.agg !== "none" ? `How much individual rows vary within each group. An ${aggWord[w.y.agg]} can hide very different spreads; a box plot shows them.` : "Anything about why groups differ.");
      cannot.push("Whether a difference is statistically significant. That needs a test, not a picture.");
      checks.push("Are any groups small? A group with few rows can look extreme by chance.");
      break;
    case "line":
    case "area":
      shows.push(`The ${measure} for each ${w.x?.timeUnit && w.x.timeUnit !== "none" ? w.x.timeUnit : "point"} of ${x ?? "x"}, connected in order.`);
      if (w.chart === "area") shows.push("The filled area emphasizes size; stacked areas are hard to compare except at the bottom layer.");
      if (colorNote) shows.push(colorNote);
      cannot.push("Why the line rises or falls. Time ordering alone doesn't show cause.");
      cannot.push("Values between the points that were measured.");
      checks.push("Are any periods missing or only partly covered? A short last month often looks like a drop.");
      break;
    case "scatter":
      shows.push(`Each dot is one row: ${x ?? "x"} across, ${y ?? "y"} up.`);
      if (colorNote) shows.push(colorNote);
      cannot.push("Cause and effect. Two numbers moving together can share a third cause.");
      cannot.push("Overlapping dots: many identical points look like one.");
      checks.push("Are there outliers pulling the overall pattern?");
      break;
    case "histogram":
      shows.push(`How values of ${x ?? "a number"} are spread: each bar counts rows within a range of values.`);
      shows.push("Bin widths are chosen by the Freedman–Diaconis rule unless you set a number of bins.");
      cannot.push("Individual values inside a bin, or the order rows were recorded in.");
      checks.push("Does changing the number of bins change the shape you see?");
      break;
    case "boxplot":
      shows.push(`For each ${x ?? "group"}: the box spans the middle 50% of ${y ?? "values"} (Q1 to Q3), the line is the median, whiskers reach the furthest points within 1.5 × IQR, and dots beyond are outliers.`);
      cannot.push("How many rows are in each group, or whether the distribution has two peaks.");
      checks.push("Compare group sizes (n) before comparing medians.");
      checks.push(`Each group draws at most ${OUTLIER_CAP} outlier dots, the furthest from the median. "Show the numbers" lists how many each group has.`);
      break;
    case "heatmap":
      shows.push(`Each cell's shade is ${measure} for one combination of ${x ?? "x"} and ${y ?? "y"}.`);
      cannot.push("Precise values. Shades are approximate, so add labels when exact numbers matter.");
      checks.push("Are empty cells truly zero, or combinations that never occur?");
      break;
    case "map":
      shows.push(`Each region's shade is ${measure}.`);
      cannot.push("Anything about population. Large regions draw the eye even when few rows are behind them.");
      checks.push("Should this be a rate (per person) rather than a total?");
      break;
    case "table":
      shows.push("The values themselves, one row per group or record.");
      cannot.push("Patterns at a glance. Use a chart to show the shape.");
      break;
  }
  if (w.filters.length) checks.push(`Filters are on (${w.filters.length}). Say so wherever you use this chart.`);
  return { shows, cannot, checks };
}
