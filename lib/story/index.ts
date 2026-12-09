// The story method engine (PRD §7.9). One entry point for the app, the server and the MCP server (§7.10).
import { compileChart, type ChartInput } from "@/lib/query/chart";

export { applyStoryStyle, contrast, CONTEXT, grayRamp, MAX_DIRECT_LABELS } from "./style";
export { checkChart, checkStory, focusChoices, headlineKind, namesOnly, scoreOf, ENGINE_VERSION, FOCUSABLE, LIMITS, PENALTY, RULES } from "./check";
export type { CheckResult, Finding, RuleId, Severity, Target, ChartCheckInput, StoryCheckInput, StoryPointInput, HeadlineKind } from "./check";

/** The title Truefield generates for a chart when the author types none: what the headline rule compares against. */
export function defaultTitle(input: ChartInput): string | undefined {
  try {
    return compileChart({ ...input, worksheet: { ...input.worksheet, format: { ...input.worksheet.format, title: undefined } } }).labels.title;
  } catch {
    return undefined;
  }
}
export { toggleFocus } from "./values";
