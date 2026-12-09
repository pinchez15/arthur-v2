"use client";
// Guided assignment checklist (decision D2). Each step's title takes you to where it's done;
// steps Truefield can't verify (check, clean) have their own tick box, separate from the link.
import { motion } from "motion/react";
import { Check, GraduationCap } from "lucide-react";
import { railSteps, type RailStep } from "@/lib/analysis/assignment";
import { useWorkspace, type View } from "@/lib/store/workspace";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

export function AssignmentRail() {
  const project = useWorkspace((s) => s.project)!;
  const update = useWorkspace((s) => s.update);
  const setView = useWorkspace((s) => s.setView);
  const addWorksheet = useWorkspace((s) => s.addWorksheet);
  const steps = railSteps(project);
  const done = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);
  const ds = project.datasets[0];
  const sheet = project.worksheets.at(-1);

  const target = (s: RailStep): (() => void) | null => {
    const go = (v: View) => () => setView(v);
    switch (s.id) {
      case "add":
        return go({ kind: "add-data" });
      case "check":
        return ds ? go({ kind: "data", datasetId: ds.id, tab: "profile" }) : null;
      case "clean":
        return ds ? go({ kind: "data", datasetId: ds.id, tab: "prepare" }) : null;
      case "chart":
      case "explain":
        if (sheet) return go({ kind: "sheet", worksheetId: sheet.id });
        return ds ? () => setView({ kind: "sheet", worksheetId: addWorksheet({ datasetId: ds.id }) }) : null;
      case "export":
        return go({ kind: "export" });
      default:
        return null;
    }
  };

  return (
    <section aria-label="Assignment checklist" className="rounded-md bg-canvas p-3 shadow-2">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-caption font-medium text-ink">
          <GraduationCap className="size-3.5" /> Assignment
        </span>
        <span className="font-mono text-caption text-body" aria-label={`${done} of ${steps.length} steps done`}>
          {done}/{steps.length}
        </span>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-canvas-soft-2" aria-hidden>
        <motion.div className="h-full rounded-full bg-ink" initial={false} animate={{ width: `${(done / steps.length) * 100}%` }} transition={{ duration: 0.2 }} />
      </div>
      <ol className="mt-3 grid gap-0.5">
        {steps.map((s) => {
          const go = target(s);
          return (
            <li key={s.id} className="flex items-center gap-1">
              {s.manual ? (
                <Checkbox
                  checked={s.done}
                  onCheckedChange={() => update((p) => void (p.assignment.done[s.id] = !p.assignment.done[s.id]))}
                  aria-label={`${s.title}: ${s.done ? "done" : "mark as done"}`}
                  className="m-1 size-4 rounded-full"
                />
              ) : (
                <span
                  className={cn("m-1 inline-flex size-4 shrink-0 items-center justify-center rounded-full", s.done ? "bg-ink text-white" : "shadow-[inset_0_0_0_1px_var(--color-hairline-strong)]")}
                  title="Completes automatically"
                  aria-hidden
                >
                  {s.done && <Check className="size-2.5" />}
                </span>
              )}
              <button
                type="button"
                disabled={!go}
                onClick={go ?? undefined}
                aria-current={s === next ? "step" : undefined}
                className={cn(
                  "min-h-6 flex-1 rounded-sm px-1 py-0.5 text-left text-caption transition-colors hover:bg-canvas-soft-2 disabled:cursor-default disabled:hover:bg-transparent",
                  s.done ? "text-body line-through decoration-hairline-strong" : s === next ? "font-medium text-ink" : "text-body",
                )}
              >
                {s.title}
                {!s.manual && <span className="sr-only">{s.done ? " (done)" : " (completes automatically)"}</span>}
              </button>
            </li>
          );
        })}
      </ol>
      {next && <p className="mt-2 border-t border-hairline pt-2 text-caption text-body">{next.hint}</p>}
    </section>
  );
}
