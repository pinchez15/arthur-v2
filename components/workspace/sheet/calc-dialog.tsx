"use client";
import { useMemo, useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { compileFormula, FUNCTION_NAMES } from "@/lib/query/calc";
import type { CalcField, Column } from "@/lib/model/schema";
import { TYPE_LABEL } from "@/lib/query/types";

const EXAMPLES = ["[exam_score] / 100", "IF([hours_studied] >= 10, \"10+ hours\", \"Under 10\")", "AVG([exam_score])", "ROUND([body_mass_g] / 1000, 1)"];

export function CalcDialog({ open, onOpenChange, columns, existing, initial, onSave }: { open: boolean; onOpenChange: (o: boolean) => void; columns: Column[]; existing: string[]; initial?: CalcField; onSave: (name: string, expr: string) => void }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [expr, setExpr] = useState(initial?.expr ?? "");
  const result = useMemo(() => {
    if (!expr.trim()) return null;
    try {
      const c = compileFormula(expr, columns);
      return { ok: true as const, type: c.type, aggregate: c.aggregate };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
    }
  }, [expr, columns]);
  const nameClash = name.trim() !== initial?.name && (existing.includes(name.trim()) || columns.some((c) => c.name === name.trim()));
  const valid = name.trim() && !nameClash && result?.ok;
  const insert = (t: string) => setExpr((e) => (e ? `${e} ${t}` : t));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{initial ? "Edit calculated field" : "New calculated field"}</DialogTitle>
          <DialogDescription>Calculated fields add a column to this dataset&rsquo;s charts. The data itself isn&rsquo;t changed.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
          <div className="grid content-start gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="cf-name">Name</Label>
              <Input id="cf-name" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={nameClash} />
              {nameClash && <p className="text-caption text-error-deep">A field with this name already exists.</p>}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="cf-expr">Formula</Label>
              <textarea id="cf-expr" value={expr} onChange={(e) => setExpr(e.target.value)} rows={4} spellCheck={false} placeholder={EXAMPLES[0]} className="w-full resize-y rounded-sm bg-canvas-soft p-2.5 font-mono text-body-sm shadow-[inset_0_0_0_1px_var(--color-hairline)] outline-none focus:shadow-[inset_0_0_0_1px_var(--color-ink)]" />
              <p className="min-h-5 text-caption" aria-live="polite">
                {result === null ? (
                  <span className="text-body">Refer to columns in square brackets, e.g. [exam_score]. Dividing by zero gives a blank.</span>
                ) : result.ok ? (
                  <span className="text-[#0b6b55]">
                    Valid · returns {TYPE_LABEL[result.type]}
                    {result.aggregate ? " · a summary (one value per group)" : " · one value per row"}
                  </span>
                ) : (
                  <span className="text-error-deep">{result.error}</span>
                )}
              </p>
            </div>
            <div>
              <p className="eyebrow">Examples</p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {EXAMPLES.map((e) => (
                  <button key={e} onClick={() => setExpr(e)} className="rounded-xs bg-canvas-soft-2 px-1.5 py-0.5 font-mono text-caption text-ink shadow-hairline hover:bg-canvas">
                    {e}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="grid max-h-72 content-start gap-3 overflow-y-auto rounded-md bg-canvas-soft p-2 shadow-hairline">
            <div>
              <p className="eyebrow px-1">Columns</p>
              {columns.map((c) => (
                <button key={c.name} onClick={() => insert(`[${c.name}]`)} className="block w-full truncate rounded-xs px-1 py-0.5 text-left font-mono text-caption hover:bg-canvas">
                  {c.name}
                </button>
              ))}
            </div>
            <div>
              <p className="eyebrow px-1">Functions</p>
              {FUNCTION_NAMES.map((f) => (
                <button key={f} onClick={() => insert(`${f}(`)} className="block w-full rounded-xs px-1 py-0.5 text-left font-mono text-caption hover:bg-canvas">
                  {f}
                </button>
              ))}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!valid} onClick={() => onSave(name.trim(), expr)}>
            <Check /> Save field
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
