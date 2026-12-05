"use client";
import { useEffect, useState } from "react";
import { Loader2, Play, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { useWorkspace } from "@/lib/store/workspace";
import { friendlyError } from "@/lib/client/use-query";
import type { CompiledDataset } from "@/lib/query/pipeline";
import type { QueryResult } from "@/lib/engine/result";
import { ident, RID } from "@/lib/query/sql";
import { TYPE_LABEL } from "@/lib/query/types";
import type { Draft } from "./step-forms";
import { cn } from "@/lib/utils";

const PLACEHOLDER = "SELECT *\nFROM input\nWHERE …";
const MAX_SHOWN = 500;

/** Wraps a user statement so `input` names the dataset (all columns except the internal row id). */
export function scoped(datasetSql: string, user: string) {
  return `WITH input AS (SELECT * EXCLUDE (${ident(RID)}) FROM (${datasetSql})) ${user.trim().replace(/;+\s*$/, "")}`;
}

function Results({ r, ms }: { r: QueryResult; ms: number }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="px-4 py-2 font-mono text-caption text-body">
        {r.rows.length >= MAX_SHOWN ? `First ${MAX_SHOWN} rows` : `${r.rows.length} rows`} · {r.columns.length} columns · {ms} ms
      </p>
      <div className="min-h-0 flex-1 overflow-auto border-t border-hairline bg-canvas">
        <table className="w-max min-w-full border-collapse text-body-sm">
          <thead className="sticky top-0 bg-canvas-soft">
            <tr>
              {r.columns.map((c) => (
                <th key={c.name} className="border-b border-r border-hairline px-3 py-1.5 text-left font-normal">
                  <span className="block font-mono text-caption font-medium text-ink">{c.name}</span>
                  <span className="block font-mono text-[11px] leading-4 text-body">{TYPE_LABEL[c.type]}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.rows.slice(0, MAX_SHOWN).map((row, i) => (
              <tr key={i} className="border-b border-hairline/70">
                {row.map((v, j) => (
                  <td key={j} className={cn("max-w-[280px] truncate border-r border-hairline/70 px-3 py-1", typeof v === "number" && "tabular text-right font-mono text-caption")}>
                    {v === null ? <span className="font-mono text-caption text-body">blank</span> : String(v)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function SqlTab({ datasetId, compiled }: { datasetId: string; compiled: CompiledDataset | null }) {
  const engine = useWorkspace((s) => s.engine);
  const applyStep = useWorkspace((s) => s.applyStep);
  const [sql, setSql] = useState("SELECT *\nFROM input\nLIMIT 100");
  const [res, setRes] = useState<{ r: QueryResult; ms: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const run = async () => {
    if (!engine || !compiled) return;
    setRunning(true);
    setErr(null);
    const t0 = performance.now();
    try {
      const r = await engine.queryUntrusted(`SELECT * FROM (${scoped(compiled.sql, sql)}) LIMIT ${MAX_SHOWN}`);
      setRes({ r, ms: Math.round(performance.now() - t0) });
    } catch (e) {
      setErr(friendlyError(e));
      setRes(null);
    } finally {
      setRunning(false);
    }
  };

  const addStep = async () => {
    if (!engine || !compiled) return;
    try {
      await engine.queryUntrusted(`SELECT * FROM (${scoped(compiled.sql, sql)}) LIMIT 0`);
      applyStep(datasetId, { op: "sql", sql });
      toast.success("Added a SQL step");
    } catch (e) {
      setErr(friendlyError(e));
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-hairline bg-canvas p-4">
        <div className="flex items-center justify-between">
          <p className="text-body-sm text-body">
            Query this dataset as <code className="rounded-xs bg-canvas-soft-2 px-1 font-mono text-caption text-ink">input</code>. One SELECT statement; it can&rsquo;t read files or change data.
          </p>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={addStep} disabled={!compiled || running}>
              <Plus /> Add as prep step
            </Button>
            <Button variant="primary" size="sm" onClick={run} disabled={!compiled || running}>
              {running ? <Loader2 className="animate-spin" /> : <Play />} Run <Kbd className="ml-1 bg-white/15 text-white shadow-none">⌘↵</Kbd>
            </Button>
          </div>
        </div>
        <textarea
          aria-label="SQL"
          value={sql}
          spellCheck={false}
          onChange={(e) => setSql(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              void run();
            }
          }}
          placeholder={PLACEHOLDER}
          className="mt-3 h-40 w-full resize-y rounded-sm bg-canvas-soft p-3 font-mono text-body-sm text-ink shadow-[inset_0_0_0_1px_var(--color-hairline)] outline-none focus:shadow-[inset_0_0_0_1px_var(--color-ink)]"
        />
      </div>
      {err && (
        <p className="m-4 rounded-md bg-error-soft/50 p-3 font-mono text-caption text-error-deep" role="alert">
          {err}
        </p>
      )}
      {res ? <Results {...res} /> : !err && <p className="p-6 text-body-sm text-body">Results appear here.</p>}
    </div>
  );
}

export function SqlStepForm({ datasetId, onChange }: { datasetId: string; onChange: (d: Draft | null) => void }) {
  const [sql, setSql] = useState("SELECT *\nFROM input");
  useEffect(() => {
    const t = setTimeout(() => onChange(sql.trim() ? { op: "sql", sql } : null), 400);
    return () => clearTimeout(t);
  }, [sql, onChange]);
  void datasetId;
  return (
    <div className="grid gap-1.5">
      <p className="text-caption text-body">
        The previous step is available as <code className="font-mono">input</code>. Write one SELECT.
      </p>
      <textarea aria-label="SQL step" value={sql} spellCheck={false} onChange={(e) => setSql(e.target.value)} className="h-48 w-full resize-y rounded-sm bg-canvas-soft p-3 font-mono text-body-sm shadow-[inset_0_0_0_1px_var(--color-hairline)] outline-none focus:shadow-[inset_0_0_0_1px_var(--color-ink)]" />
    </div>
  );
}
