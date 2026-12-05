"use client";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, Check, CircleDashed, FileText, Loader2, Redo2, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useWorkspace } from "@/lib/store/workspace";
import { usePrepDraft } from "@/lib/store/prep-draft";
import { useDataset } from "@/lib/client/use-dataset";
import { friendlyError, useAsync } from "@/lib/client/use-query";
import { compileDataset, describeStep } from "@/lib/query/pipeline";
import { ident, RID } from "@/lib/query/sql";
import type { Project, StepOp } from "@/lib/model/schema";
import { cn, formatCount } from "@/lib/utils";
import { OP_LABEL, STEP_GROUPS, StepForm, type Draft } from "./step-forms";
import { ClusterReview } from "./cluster-review";
import { SqlStepForm } from "./sql-tab";
import { ValueText } from "./value-text";
import { Badge } from "@/components/ui/badge";

/** Columns a step changes in place (rows keep their identity, so before/after can be paired). */
function changedColumns(d: Draft): string[] | null {
  switch (d.op) {
    case "trim":
      return d.columns;
    case "case":
    case "replace":
    case "fill_null":
    case "cast":
    case "cluster_merge":
      return [d.column];
    default:
      return null;
  }
}

function withDraft(p: Project, datasetId: string, d: Draft): Project {
  const next = structuredClone(p);
  const ds = next.datasets.find((x) => x.id === datasetId)!;
  ds.steps = [...ds.steps.slice(0, ds.cursor), { ...d, id: "step_preview", at: 0 } as never];
  ds.cursor = ds.steps.length;
  return next;
}

export interface Preview {
  before: number;
  after: number;
  changed: number | null;
  sample: { before: unknown; after: unknown; n: number }[];
  mappings: number;
  newColumns: string[];
  error?: string;
}

function usePreview(datasetId: string, draft: Draft | null) {
  const project = useWorkspace((s) => s.project)!;
  const engine = useWorkspace((s) => s.engine);
  return useAsync<Preview>(
    draft && engine
      ? async () => {
          const before = await compileDataset(project, datasetId, { describe: engine.describe });
          const after = await compileDataset(withDraft(project, datasetId, draft), datasetId, { describe: engine.describe });
          const counts = await engine.query(`SELECT (SELECT count(*) FROM (${before.sql})), (SELECT count(*) FROM (${after.sql}))`);
          const cols = changedColumns(draft);
          let changed: number | null = null;
          let sample: Preview["sample"] = [];
          let mappings = 0;
          if (cols?.length) {
            const c = cols[0]!;
            const q = `SELECT b.${ident(c)}::VARCHAR AS bv, a.${ident(c)}::VARCHAR AS av FROM (${before.sql}) b JOIN (${after.sql}) a USING (${ident(RID)}) WHERE b.${ident(c)}::VARCHAR IS DISTINCT FROM a.${ident(c)}::VARCHAR`;
            const r = await engine.query(`SELECT count(*), count(DISTINCT (bv, av)) FROM (${q})`);
            changed = Number(r.rows[0]?.[0] ?? 0);
            mappings = Number(r.rows[0]?.[1] ?? 0);
            const s = await engine.query(`SELECT bv, av, count(*) n FROM (${q}) GROUP BY ALL ORDER BY n DESC, bv LIMIT 8`);
            sample = s.rows.map((x) => ({ before: x[0], after: x[1], n: Number(x[2]) }));
          }
          const newColumns = after.columns.map((c) => c.name).filter((n) => !before.columns.some((c) => c.name === n));
          return { before: Number(counts.rows[0]?.[0] ?? 0), after: Number(counts.rows[0]?.[1] ?? 0), changed, sample, mappings, newColumns };
        }
      : null,
    [JSON.stringify(draft), datasetId, project.datasets, engine],
  );
}

export function PrepareTab({ datasetId }: { datasetId: string }) {
  const project = useWorkspace((s) => s.project)!;
  const { applyStep, undo, redo, removeStep } = useWorkspace();
  const ds = project.datasets.find((d) => d.id === datasetId)!;
  const compiled = useDataset(datasetId);
  const pending = usePrepDraft((s) => s.draft);
  const clearPending = usePrepDraft((s) => s.set);
  const [op, setOp] = useState<StepOp | null>(null);
  const [initialColumn, setInitialColumn] = useState<string | undefined>();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [formKey, setFormKey] = useState(0);
  const preview = usePreview(datasetId, draft);

  useEffect(() => {
    if (pending && pending.datasetId === datasetId) {
      setOp(pending.op);
      setInitialColumn(pending.column);
      setDraft(null);
      setFormKey((k) => k + 1);
      clearPending(null);
    }
  }, [pending, datasetId, clearPending]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, [contenteditable]")) return;
      e.preventDefault();
      if (e.shiftKey) redo(datasetId);
      else undo(datasetId);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [datasetId, undo, redo]);

  const src = ds.base.kind === "source" ? project.sources.find((s) => s.id === (ds.base as { sourceId: string }).sourceId) : undefined;
  const columns = compiled.data?.columns ?? [];

  const apply = () => {
    if (!draft || !preview.data) return;
    // The new row in the step history (with Undo beside it) is the confirmation; no toast to linger.
    applyStep(datasetId, draft, { before: preview.data.before, after: preview.data.after, changed: preview.data.changed });
    setOp(null);
    setDraft(null);
  };

  const choose = (o: StepOp) => {
    setOp(o);
    setInitialColumn(undefined);
    setDraft(null);
    setFormKey((k) => k + 1);
  };

  return (
    <div className="flex h-full">
      <aside className="flex w-[340px] shrink-0 flex-col border-r border-hairline bg-canvas">
        <div className="flex items-center justify-between border-b border-hairline px-4 py-2.5">
          <h2 className="text-body-sm font-medium">Steps</h2>
          <div className="flex items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Undo" disabled={ds.cursor === 0} onClick={() => undo(datasetId)}>
                  <Undo2 />
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                Undo <Kbd>⌘Z</Kbd>
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Redo" disabled={ds.cursor >= ds.steps.length} onClick={() => redo(datasetId)}>
                  <Redo2 />
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                Redo <Kbd>⇧⌘Z</Kbd>
              </TooltipContent>
            </Tooltip>
          </div>
        </div>
        <ol className="min-h-0 flex-1 overflow-y-auto p-3">
          <li className="relative flex gap-3 pb-4">
            <span className="relative z-10 mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-canvas-soft-2 shadow-hairline">
              <FileText className="size-3" />
            </span>
            <div className="min-w-0">
              <p className="text-body-sm font-medium">Original</p>
              <p className="truncate font-mono text-caption text-body">{src ? `${src.fileName} · ${formatCount(src.rowCount)} rows` : ds.base.kind === "join" ? "Joined datasets" : "Stacked datasets"}</p>
            </div>
            {ds.steps.length > 0 && <span className="absolute left-[9px] top-6 h-full w-px bg-hairline" aria-hidden />}
          </li>
          <AnimatePresence initial={false}>
            {ds.steps.map((s, i) => {
              const applied = i < ds.cursor;
              const audit = [...project.audit].reverse().find((a) => a.stepId === s.id && a.action === "apply");
              return (
                <motion.li key={s.id} layout initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="group relative flex gap-3 pb-4">
                  <span className={cn("relative z-10 mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px]", applied ? "bg-ink text-white" : "bg-canvas text-body shadow-[inset_0_0_0_1px_var(--color-hairline-strong)]")}>{applied ? i + 1 : <CircleDashed className="size-3" />}</span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-caption font-medium text-body">
                      {OP_LABEL[s.op]}
                      {!applied && (
                        <Badge tone="neutral" className="gap-1">
                          <Undo2 className="size-3" aria-hidden /> Undone
                        </Badge>
                      )}
                    </p>
                    <p className={cn("break-words text-body-sm", applied ? "text-ink" : "text-body line-through decoration-hairline-strong")}>{describeStep(s)}</p>
                    {audit && ((audit.rowsBefore != null && audit.rowsAfter != null && audit.rowsBefore !== audit.rowsAfter) || audit.valuesChanged) ? (
                      <p className="tabular font-mono text-caption text-body">
                        {[
                          audit.rowsBefore != null && audit.rowsAfter != null && audit.rowsBefore !== audit.rowsAfter ? `${formatCount(audit.rowsBefore)} → ${formatCount(audit.rowsAfter)} rows` : null,
                          audit.valuesChanged ? `${formatCount(audit.valuesChanged)} value${audit.valuesChanged === 1 ? "" : "s"} changed` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    ) : null}
                    {s.op === "cluster_merge" && (
                      <details className="mt-1 text-caption">
                        <summary className="-mx-1 inline-flex min-h-6 cursor-pointer items-center rounded-xs px-1 text-body hover:bg-canvas-soft-2 hover:text-ink">What it merged</summary>
                        <ul className="mt-1 grid gap-1">
                          {s.clusters.map((c, k) => (
                            <li key={k} className="flex flex-wrap items-center gap-1 font-mono">
                              {c.values.map((v) => (
                                <span key={v} className="rounded-xs bg-canvas-soft px-1 shadow-hairline">
                                  <ValueText value={v} />
                                </span>
                              ))}
                              <ArrowRight className="size-3 text-body" aria-label="become" />
                              <span className="rounded-xs bg-canvas px-1 text-ink shadow-hairline">
                                <ValueText value={c.to} />
                              </span>
                              {c.rows != null && <span className="tabular text-body">· {formatCount(c.rows)} row{c.rows === 1 ? "" : "s"}</span>}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {!applied && <p className="text-caption text-body">Not applied. Use Redo to bring it back.</p>}
                  </div>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button variant="ghost" size="icon-sm" className="text-body opacity-60 group-hover:opacity-100 focus-visible:opacity-100" aria-label={`Delete step ${i + 1}`} onClick={() => removeStep(datasetId, s.id)}>
                        <Trash2 />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Delete step (later steps re-run)</TooltipContent>
                  </Tooltip>
                  {i < ds.steps.length - 1 && <span className="absolute left-[9px] top-6 h-full w-px bg-hairline" aria-hidden />}
                </motion.li>
              );
            })}
          </AnimatePresence>
          {ds.steps.length === 0 && <li className="ml-8 text-caption text-body">No steps yet. Every change you make is listed here, in order, and can be undone.</li>}
        </ol>
      </aside>

      <section className="min-w-0 flex-1 overflow-y-auto bg-canvas-soft">
        <AnimatePresence mode="wait" initial={false}>
        {!op ? (
          <motion.div key="list" initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.14 }} className="mx-auto max-w-[880px] p-6">
            <h2 className="text-display-sm">Add a step</h2>
            <p className="mt-1 text-body-sm text-body">Each step is previewed before it&rsquo;s applied, and you can undo it at any time.</p>
            <div className="mt-6 grid gap-6">
              {STEP_GROUPS.map((g) => (
                <div key={g.title}>
                  <p className="eyebrow">{g.title}</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {g.ops.map((o) => (
                      <button key={o.op} onClick={() => choose(o.op)} className="rounded-md bg-canvas px-4 py-3 text-left shadow-2 transition-shadow hover:shadow-4">
                        <span className="block text-body-sm font-medium">{o.label}</span>
                        <span className="block text-caption text-body">{o.hint}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        ) : (
          <motion.div key="form" initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 8 }} transition={{ duration: 0.14 }} className="grid min-h-full lg:grid-cols-[minmax(300px,380px)_1fr]">
            <div className="border-r border-hairline bg-canvas p-5">
              <button type="button" onClick={() => (setOp(null), setDraft(null))} className="-mx-1 inline-flex min-h-6 items-center gap-1 rounded-xs px-1 text-caption text-body hover:bg-canvas-soft-2 hover:text-ink pointer-coarse:min-h-11">
                <ArrowLeft className="size-3.5" /> All steps
              </button>
              <h2 className="mt-3 text-display-sm">{OP_LABEL[op]}</h2>
              <div className="mt-4 grid gap-4" key={formKey}>
                {op === "cluster_merge" ? (
                  <ClusterReview datasetId={datasetId} columns={columns} initialColumn={initialColumn} onChange={setDraft} />
                ) : op === "sql" ? (
                  <SqlStepForm datasetId={datasetId} onChange={setDraft} />
                ) : (
                  <StepForm op={op} columns={columns} initialColumn={initialColumn} onChange={setDraft} />
                )}
              </div>
            </div>
            <PreviewPanel draft={draft} preview={preview} onApply={apply} />
          </motion.div>
        )}
        </AnimatePresence>
      </section>
    </div>
  );
}

function PreviewPanel({ draft, preview, onApply }: { draft: Draft | null; preview: ReturnType<typeof usePreview>; onApply: () => void }) {
  const p = preview.data;
  const rowsDelta = p ? p.after - p.before : 0;
  const noop = p && rowsDelta === 0 && p.changed === 0 && p.newColumns.length === 0 && draft && changedColumns(draft) !== null;
  return (
    <div className="flex flex-col p-5">
      <p className="eyebrow">Preview</p>
      {!draft ? (
        <p className="mt-3 text-body-sm text-body">Fill in the step to see what it would change.</p>
      ) : preview.loading && !p ? (
        <p className="mt-3 flex items-center gap-2 text-body-sm text-body">
          <Loader2 className="size-4 animate-spin" /> Computing…
        </p>
      ) : preview.error ? (
        <p className="mt-3 rounded-md bg-error-soft/50 p-3 text-body-sm text-error-deep" role="alert">
          {friendlyError(preview.error)}
        </p>
      ) : p ? (
        <div className="relative mt-3 grid gap-4" aria-busy={preview.loading}>
          {preview.loading && (
            <span className="absolute right-0 top-0 inline-flex items-center gap-1.5 text-caption text-body" role="status">
              <Loader2 className="size-3 animate-spin" aria-hidden /> Updating
            </span>
          )}
          <div className="flex flex-wrap gap-6">
            <div>
              <p className="text-caption text-body">Rows</p>
              <p className="tabular flex items-center gap-1.5 font-mono text-body-md">
                {formatCount(p.before)} <ArrowRight className="size-3.5 text-body" /> <span className={rowsDelta < 0 ? "text-warning-deep" : ""}>{formatCount(p.after)}</span>
              </p>
              {rowsDelta !== 0 && <p className="font-mono text-caption text-body">{rowsDelta < 0 ? `${formatCount(-rowsDelta)} rows left out` : `${formatCount(rowsDelta)} rows added`}</p>}
            </div>
            {p.changed !== null && (
              <div>
                <p className="text-caption text-body">Values changed</p>
                <p className="tabular font-mono text-body-md">{formatCount(p.changed)}</p>
              </div>
            )}
            {p.newColumns.length > 0 && (
              <div>
                <p className="text-caption text-body">New columns</p>
                <p className="font-mono text-body-sm">{p.newColumns.join(", ")}</p>
              </div>
            )}
          </div>
          {p.sample.length > 0 && (
            <div className="hairline-over overflow-hidden rounded-md bg-canvas shadow-2">
              {/* Fixed layout: long values wrap inside their column, so the Rows counts never leave the card. */}
              <table className="w-full table-fixed text-body-sm">
                <colgroup>
                  <col />
                  <col className="w-6" />
                  <col />
                  <col className="w-16" />
                </colgroup>
                <caption className="border-b border-hairline px-3 py-2 text-left text-caption text-body">
                  {p.mappings > p.sample.length ? `The ${p.sample.length} most common of ${formatCount(p.mappings)} changes` : `All ${p.sample.length} change${p.sample.length === 1 ? "" : "s"}`}, with the rows each one affects
                </caption>
                <thead>
                  <tr className="border-b border-hairline bg-canvas-soft text-left">
                    <th scope="col" className="px-3 py-1.5 font-mono text-caption font-medium text-body">Before</th>
                    <th className="w-6" aria-hidden />
                    <th scope="col" className="px-3 py-1.5 font-mono text-caption font-medium text-body">After</th>
                    <th scope="col" className="px-3 py-1.5 text-right font-mono text-caption font-medium text-body">Rows</th>
                  </tr>
                </thead>
                <tbody>
                  {p.sample.map((s, i) => (
                    <tr key={i} className="border-b border-hairline last:border-0">
                      <td className="break-words px-3 py-1.5 align-top font-mono text-caption">{s.before === null ? <span className="text-body">blank</span> : <ValueText value={String(s.before)} />}</td>
                      <td className="text-body">
                        <ArrowRight className="size-3" />
                      </td>
                      <td className="break-words px-3 py-1.5 align-top font-mono text-caption">{s.after === null ? <span className="text-body">blank</span> : <ValueText value={String(s.after)} />}</td>
                      <td className="tabular px-3 py-1.5 text-right font-mono text-caption text-body">{formatCount(s.n)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {noop && <p className="text-body-sm text-body">This step wouldn&rsquo;t change anything.</p>}
          {draft.op === "cast" && p.sample.some((s) => s.after === null && s.before !== null) && (
            <p className="rounded-md bg-warning-soft/60 p-3 text-body-sm text-warning-deep">Some values can&rsquo;t be converted and would become blank. Check them before applying.</p>
          )}
        </div>
      ) : null}
      <div className="mt-auto flex justify-end pt-6">
        <Button variant="primary" disabled={!draft || !p || preview.loading || !!preview.error} onClick={onApply}>
          <Check /> Apply step
        </Button>
      </div>
    </div>
  );
}
