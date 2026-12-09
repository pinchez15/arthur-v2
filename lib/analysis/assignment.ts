// Guided assignment checklist (decision D2). Progress is derived from real project state where
// possible; the student ticks the rest. Truefield never writes the answers.
import type { Project, Worksheet } from "@/lib/model/schema";
import { compileChart } from "@/lib/query/chart";

/**
 * A sheet counts as a chosen chart once it compiles to a drawable chart: the right fields for its type.
 * Checked against the source's columns (steps can rename; then the field test is the fallback).
 */
export function sheetMakesAChart(p: Project, w: Worksheet): boolean {
  if (!w.x && !w.y) return false;
  const ds = p.datasets.find((d) => d.id === w.datasetId);
  const src = ds?.base.kind === "source" ? p.sources.find((s) => s.id === (ds.base as { sourceId: string }).sourceId) : undefined;
  if (!ds || !src || ds.steps.some((s) => s.op === "rename" || s.op === "cast" || s.op === "sql" || s.op === "split" || s.op === "combine" || s.op === "remove_columns")) return true;
  try {
    compileChart({ worksheet: w, datasetSql: "SELECT 1", columns: src.columns, calcFields: ds.calcFields });
    return true;
  } catch {
    return false;
  }
}

export interface RailStep {
  id: "add" | "check" | "clean" | "chart" | "explain" | "export";
  title: string;
  hint: string;
  done: boolean;
  manual: boolean;
}

export function railSteps(p: Project): RailStep[] {
  const m = p.assignment.done;
  const cleaned = p.datasets.some((d) => d.cursor > 0);
  const explained = p.story.some((s) => s.text.trim().length > 0) || p.worksheets.some((w) => (w.notes ?? "").trim().length > 0);
  return [
    { id: "add", title: "Add your data", hint: "Import the file from your assignment, or a sample.", done: p.sources.length > 0, manual: false },
    { id: "check", title: "Check the data", hint: "Read the profile: types, blanks, odd values.", done: !!m.check, manual: true },
    { id: "clean", title: "Clean what's wrong", hint: "Fix issues with named steps, or note that none were needed.", done: cleaned || !!m.clean, manual: true },
    { id: "chart", title: "Choose a chart", hint: "Pick one that answers your question. Read why it fits.", done: p.worksheets.some((w) => sheetMakesAChart(p, w)), manual: false },
    { id: "explain", title: "Explain it in your words", hint: "Write what the chart shows and its limits. Truefield won't write this for you.", done: explained, manual: false },
    { id: "export", title: "Export for submission", hint: "Download the chart with its source note.", done: p.exports.length > 0, manual: false },
  ];
}
