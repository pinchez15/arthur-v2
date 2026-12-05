"use client";
import { motion } from "motion/react";
import { Check, GraduationCap } from "lucide-react";
import { railSteps } from "@/lib/analysis/assignment";
import { useWorkspace } from "@/lib/store/workspace";
import { cn } from "@/lib/utils";

export function AssignmentRail() {
  const project = useWorkspace((s) => s.project)!;
  const update = useWorkspace((s) => s.update);
  const steps = railSteps(project);
  const done = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);
  return (
    <section aria-label="Assignment checklist" className="rounded-md bg-canvas p-3 shadow-2">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-caption font-medium text-ink">
          <GraduationCap className="size-3.5" /> Assignment
        </span>
        <span className="font-mono text-caption text-body">
          {done}/{steps.length}
        </span>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-canvas-soft-2">
        <motion.div className="h-full rounded-full bg-ink" initial={false} animate={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ol className="mt-3 grid gap-0.5">
        {steps.map((s) => (
          <li key={s.id}>
            <button
              disabled={!s.manual}
              onClick={() => update((p) => void (p.assignment.done[s.id] = !p.assignment.done[s.id]))}
              title={s.manual ? (s.done ? "Mark as not done" : "Mark as done") : "Completes automatically"}
              className={cn("flex w-full items-start gap-2 rounded-sm px-1 py-1 text-left", s.manual && "hover:bg-canvas-soft-2", !s.manual && "cursor-default")}
            >
              <span className={cn("mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full", s.done ? "bg-ink text-white" : "shadow-[inset_0_0_0_1px_var(--color-hairline-strong)]")}>
                {s.done && <Check className="size-2.5" />}
              </span>
              <span className={cn("text-caption", s.done ? "text-body line-through decoration-hairline-strong" : s === next ? "font-medium text-ink" : "text-body")}>{s.title}</span>
            </button>
          </li>
        ))}
      </ol>
      {next && <p className="mt-2 border-t border-hairline pt-2 text-caption text-body">{next.hint}</p>}
    </section>
  );
}
