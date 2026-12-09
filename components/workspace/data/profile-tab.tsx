"use client";
import { useMemo } from "react";
import { Info, TriangleAlert, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useSql } from "@/lib/client/use-query";
import { distributionsSql, issuesFor, parseDistributions, parseProfile, profileSql, type ColumnProfile, type ProfileIssue } from "@/lib/analysis/profile";
import type { CompiledDataset } from "@/lib/query/pipeline";
import { isNumeric, TYPE_LABEL } from "@/lib/query/types";
import { useWorkspace } from "@/lib/store/workspace";
import { usePrepDraft } from "@/lib/store/prep-draft";
import { cn, formatCount } from "@/lib/utils";
import { ValueText } from "./value-text";

const fmt = (v: string | number | null) => (v === null ? "—" : typeof v === "number" ? (Number.isInteger(v) ? v.toLocaleString() : v.toLocaleString(undefined, { maximumFractionDigits: 2 })) : v);

export function ProfileTab({ datasetId, compiled }: { datasetId: string; compiled: CompiledDataset | null }) {
  const q = useSql(compiled ? profileSql(compiled.sql, compiled.columns) : null);
  const profile = useMemo(() => (q.data && compiled ? parseProfile(q.data, compiled.columns) : null), [q.data, compiled]);
  const issues = useMemo(() => profile?.columns.flatMap(issuesFor) ?? [], [profile]);
  const distQ = useSql(compiled ? distributionsSql(compiled.sql, compiled.columns) : null);
  const dists = useMemo(() => (distQ.data && compiled ? parseDistributions(distQ.data.rows, compiled.columns) : null), [distQ.data, compiled]);
  const warn = issues.filter((i) => i.severity === "warn");

  if (q.error) return <p className="m-6 text-body-sm text-error-deep">{q.error}</p>;
  if (!profile || !compiled)
    return (
      <div className="grid gap-3 p-6 sm:grid-cols-2 xl:grid-cols-3" aria-busy>
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-52 animate-pulse rounded-md bg-canvas shadow-hairline" />
        ))}
      </div>
    );

  return (
    <div className="h-full overflow-y-auto">
      <div className="px-6 py-5">
        <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
          <Stat label="Rows" value={formatCount(profile.rows)} />
          <Stat label="Columns" value={String(compiled.columns.length)} />
          <Stat label="Blank cells" value={formatCount(profile.columns.reduce((a, c) => a + c.nulls, 0))} />
          <Stat label="Things to check" value={String(warn.length)} tone={warn.length ? "warn" : undefined} />
        </div>
        {warn.length > 0 && (
          <p className="mt-4 flex items-center gap-2 text-body-sm text-body">
            <Info className="size-4 shrink-0" /> Issues are suggestions, not errors. Fixing one adds a named step you can undo; the original file is never changed.
          </p>
        )}
        <CheckDone />
      </div>
      <div className="grid gap-3 px-6 pb-8 sm:grid-cols-2 xl:grid-cols-3">
        {profile.columns.map((c, i) => (
          <ColumnCard key={c.name} datasetId={datasetId} dist={dists?.get(c.name) ?? (distQ.error ? { failed: true } : null)} p={c} rawType={compiled.columns[i]?.rawType} issues={issues.filter((x) => x.column === c.name)} />
        ))}
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "warn" }) {
  return (
    <div>
      <p className="eyebrow">{label}</p>
      <p className={cn("tabular mt-0.5 font-mono text-display-sm font-medium", tone === "warn" ? "text-warning-deep" : "text-ink")}>{value}</p>
    </div>
  );
}

function ColumnCard({ datasetId, dist, p, rawType, issues }: { datasetId: string; dist: { hist?: number[]; top?: { value: string | null; n: number }[]; failed?: boolean } | null; p: ColumnProfile; rawType?: string; issues: ProfileIssue[] }) {
  const numeric = isNumeric(p);
  const setView = useWorkspace((s) => s.setView);
  const setDraft = usePrepDraft((s) => s.set);
  const fix = (i: ProfileIssue) => {
    const op = { trim: "trim", cast: "cast", fill_null: "fill_null", cluster: "cluster_merge", remove: "remove_columns", dedupe: "dedupe" } as const;
    if (!i.fix) return;
    setDraft({ datasetId, op: op[i.fix], column: p.name });
    setView({ kind: "data", datasetId, tab: "prepare" });
  };
  const nullPct = p.rows ? p.nulls / p.rows : 0;
  const nonNull = p.rows - p.nulls;

  return (
    <article className="flex h-full flex-col rounded-md bg-canvas shadow-2">
      <header className="flex items-start justify-between gap-2 border-b border-hairline px-4 py-3">
        <div className="min-w-0">
          <h3 className="truncate font-mono text-body-sm font-medium" title={p.name}>
            {p.name}
          </h3>
          <p className="font-mono text-caption text-body">
            {TYPE_LABEL[p.type]}
            {rawType && rawType !== p.type ? ` · ${rawType}` : ""}
          </p>
        </div>
        {issues.some((i) => i.severity === "warn") && (
          <Badge tone="warning" className="shrink-0 gap-1">
            <TriangleAlert /> Check
          </Badge>
        )}
      </header>
      <div className="grid grid-cols-3 gap-2 px-4 pt-3 text-caption">
        <Mini label="Blank" value={`${p.nulls.toLocaleString()}`} sub={p.nulls ? `${Math.round(nullPct * 1000) / 10}%` : undefined} />
        <Mini label="Distinct (est.)" value={p.distinct.toLocaleString()} title="Estimated with a fast approximate count, so it can be off by a few percent. Use Group or a SQL count for an exact number." />
        {numeric && p.distinct > 12 ? (
          <Mini label="Mean" value={fmt(p.mean)} />
        ) : numeric ? (
          // Few distinct numbers (years, ratings, codes): an average rarely means anything; show the range.
          <Mini label="Range" value={`${fmt(p.min)}–${fmt(p.max)}`} />
        ) : (
          <Mini label="Filled" value={nonNull.toLocaleString()} />
        )}
      </div>
      {nullPct > 0 && (
        <div className="mx-4 mt-2 h-1 overflow-hidden rounded-full bg-canvas-soft-2" aria-hidden>
          <div className="h-full bg-warning" style={{ width: `${Math.max(2, nullPct * 100)}%` }} />
        </div>
      )}
      <div className="flex-1 px-4 py-3">
        {dist?.failed ? (
          <p className="text-caption text-body">Truefield couldn&rsquo;t compute this column&rsquo;s distribution. The counts above are still correct.</p>
        ) : numeric ? (
          <>
            <Histogram bins={dist?.hist ?? null} lo={typeof p.min === "number" ? p.min : Number(p.min)} hi={typeof p.max === "number" ? p.max : Number(p.max)} name={p.name} />
          </>
        ) : (
          <TopValues rows={dist?.top ?? null} total={p.rows} />
        )}
      </div>
      {issues.length > 0 && (
        <ul className="grid gap-2 border-t border-hairline px-4 py-3">
          {issues.map((i) => (
            <li key={i.kind} className="flex items-start gap-2 text-caption">
              <span className={cn("mt-1 size-1.5 shrink-0 rounded-full", i.severity === "warn" ? "bg-warning" : "bg-hairline-strong")} />
              <span className="flex-1 text-body">{i.message}</span>
              {i.fix && (
                <Button variant="secondary" size="sm" className="h-6 shrink-0 px-2 text-caption" onClick={() => fix(i)} aria-label={`Fix in Prepare: ${i.message}`} title="Opens a pre-filled step in Prepare. Nothing changes until you apply it.">
                  <Wand2 className="size-3" /> Fix
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

function Mini({ label, value, sub, title }: { label: string; value: string | number; sub?: string; title?: string }) {
  return (
    <div title={title}>
      <p className="text-body">{label}</p>
      <p className="tabular truncate font-mono text-ink">
        {value}
        {sub && <span className="ml-1 text-body">{sub}</span>}
      </p>
    </div>
  );
}

/** Equal-width bins from the column's min to max. Each bar names its range; a table carries the same for screen readers. */
function Histogram({ bins, lo, hi, name }: { bins: number[] | null; lo: number; hi: number; name: string }) {
  if (!bins) return <div className="h-16 animate-pulse rounded-sm bg-canvas-soft-2" />;
  const max = Math.max(1, ...bins);
  const w = Number.isFinite(lo) && Number.isFinite(hi) && hi > lo ? (hi - lo) / bins.length : null;
  const range = (i: number) => (w === null ? `All values (${fmt(lo)})` : `${fmt(lo + i * w)} to ${fmt(lo + (i + 1) * w)}`);
  const shown = bins.map((n, i) => ({ n, i })).filter((b) => b.n > 0 || w !== null);
  return (
    <>
      {/* The scale: the tallest bar's row count, so heights can be read as numbers. */}
      <div className="mb-1 flex justify-between font-mono text-caption text-body">
        <span>Rows per range</span>
        <span className="tabular">tallest {max.toLocaleString()}</span>
      </div>
      <div className="flex h-16 items-end gap-px border-b border-hairline-strong" aria-hidden>
        {bins.map((n, i) => (
          <div key={i} className="flex-1 rounded-t-[2px] bg-link/80 hover:bg-link" style={{ height: `${(n / max) * 100}%` }} title={`${range(i)}: ${n.toLocaleString()} rows`} />
        ))}
      </div>
      <div className="mt-1 flex justify-between font-mono text-caption text-body">
        <span>{fmt(lo)}</span>
        <span>{fmt(hi)}</span>
      </div>
      <details className="mt-2 text-caption text-body">
        <summary className="-mx-1 inline-flex min-h-6 cursor-pointer items-center rounded-xs px-1 hover:bg-canvas-soft-2 hover:text-ink pointer-coarse:min-h-11">
          {w === null ? "Show the value" : `Show the ${bins.length} ranges`}
        </summary>
        <table className="mt-1 w-full">
          <caption className="sr-only">Histogram of {name}: rows in each of {bins.length} equal-width ranges</caption>
          <thead>
            <tr className="text-left">
              <th scope="col" className="py-0.5 font-normal">Range</th>
              <th scope="col" className="py-0.5 text-right font-normal">Rows</th>
            </tr>
          </thead>
          <tbody className="tabular font-mono">
            {shown.map(({ n, i }) => (
              <tr key={i} className="border-t border-hairline/70">
                <th scope="row" className="py-0.5 text-left font-normal">{range(i)}</th>
                <td className="py-0.5 text-right text-ink">{n.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

function TopValues({ rows, total }: { rows: { value: string | null; n: number }[] | null; total: number }) {
  if (!rows) return <div className="h-24 animate-pulse rounded-sm bg-canvas-soft-2" />;
  return (
    <>
    <p className="mb-1.5 flex justify-between text-caption text-body">
      <span>Most common values</span>
      <span>Rows</span>
    </p>
    <ul className="grid gap-1.5" aria-label="Most common values and their row counts">
      {rows.map(({ value: v, n }, i) => {
        const share = Number(n) / Math.max(1, total);
        return (
          <li key={i} className="grid grid-cols-[1fr_auto] items-center gap-2 text-caption">
            <div className="relative h-5 overflow-hidden rounded-xs bg-canvas-soft-2">
              <div className="absolute inset-y-0 left-0 bg-link-bg-soft" style={{ width: `${share * 100}%` }} />
              <span className={cn("relative block truncate px-1.5 leading-5", v === null ? "font-mono text-body" : "text-ink")}>{v === null ? "blank" : String(v) === "" ? "(empty)" : <ValueText value={String(v)} />}</span>
            </div>
            <span className="tabular w-12 text-right font-mono text-body">{Number(n).toLocaleString()}</span>
          </li>
        );
      })}
    </ul>
    </>
  );
}

/** For assignments: once the student has read the profile, one click ticks "Check the data". */
function CheckDone() {
  const enabled = useWorkspace((s) => s.project?.assignment.enabled);
  const done = useWorkspace((s) => !!s.project?.assignment.done.check);
  const update = useWorkspace((s) => s.update);
  if (!enabled) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md bg-canvas px-4 py-3 shadow-hairline">
      <p className="min-w-0 flex-1 text-body-sm text-body">
        {done ? "\u201cCheck the data\u201d is ticked in your checklist." : "When you\u2019ve read each column\u2019s type, blanks and odd values, tick \u201cCheck the data\u201d in your checklist."}
      </p>
      <Button variant={done ? "ghost" : "secondary"} size="sm" onClick={() => update((p) => void (p.assignment.done.check = !done))}>
        {done ? "Untick" : "I\u2019ve checked the data"}
      </Button>
    </div>
  );
}
