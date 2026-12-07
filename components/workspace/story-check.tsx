"use client";
// Story check results (PRD §7.9): a score and plain-language findings. Shared by the sheet and story views.
import { Gauge } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { CheckResult, RuleId, Severity, Target } from "@/lib/story";

const TONE: Record<Severity, "danger" | "warning" | "neutral"> = { high: "danger", medium: "warning", low: "neutral" };
const WORD: Record<Severity, string> = { high: "Fix first", medium: "Worth fixing", low: "Polish" };

const key = (t: Target) => (t.kind === "worksheet" || t.kind === "point" ? t.id : t.kind === "brief" ? t.field : "story");

export function StoryCheckList({ result, title = "Story check", empty, actions = {} }: { result: CheckResult; title?: string; empty: string; actions?: Partial<Record<RuleId, { label: string; run: () => void }>> }) {
  return (
    <section aria-labelledby="story-check-h">
      <div className="flex items-center justify-between gap-2">
        <h3 id="story-check-h" className="eyebrow flex items-center gap-1.5">
          <Gauge className="size-3.5" /> {title}
        </h3>
        <Badge tone={result.score >= 85 ? "success" : result.score >= 60 ? "warning" : "danger"} mono aria-label={`Score ${result.score} out of 100`}>
          {result.score}/100
        </Badge>
      </div>
      {result.findings.length === 0 ? (
        <p className="mt-2 text-body-sm text-body">{empty}</p>
      ) : (
        <ul className="mt-2 grid gap-2">
          {result.findings.map((f) => (
            <li key={`${f.rule}-${key(f.target)}`} className="grid gap-1 rounded-md bg-canvas-soft p-2.5 shadow-hairline">
              <Badge tone={TONE[f.severity]} className="w-fit">
                {WORD[f.severity]}
              </Badge>
              <p className="text-body-sm text-ink">{f.message}</p>
              <p className="text-caption text-body">{f.fix}</p>
              {actions[f.rule] && (
                <Button variant="secondary" size="sm" className="mt-1 w-fit" onClick={actions[f.rule]!.run}>
                  {actions[f.rule]!.label}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-caption text-body">The check looks at form, not at what your data means. The point is yours to make.</p>
    </section>
  );
}
