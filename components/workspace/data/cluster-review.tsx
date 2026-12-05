"use client";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { useDataset } from "@/lib/client/use-dataset";
import { useSql } from "@/lib/client/use-query";
import { clusterSql, parseClusters, type ClusterMethod } from "@/lib/analysis/cluster";
import type { Column } from "@/lib/model/schema";
import { TYPE_LABEL } from "@/lib/query/types";
import type { Draft } from "./step-forms";
import { ValueText } from "./value-text";

export function ClusterReview({ datasetId, columns, initialColumn, onChange }: { datasetId: string; columns: Column[]; initialColumn?: string; onChange: (d: Draft | null) => void }) {
  const compiled = useDataset(datasetId);
  const [column, setColumn] = useState(initialColumn ?? (columns.find((c) => c.type === "VARCHAR" && !/(^|_)(id|uuid|key|code)$/i.test(c.name)) ?? columns.find((c) => c.type === "VARCHAR"))?.name);
  const [method, setMethod] = useState<ClusterMethod>("fingerprint");
  const q = useSql(compiled.data && column ? clusterSql(compiled.data.sql, column, method) : null);
  const clusters = q.data ? parseClusters(q.data.rows) : [];
  const [picked, setPicked] = useState<Record<string, { on: boolean; to: string }>>({});

  useEffect(() => setPicked({}), [column, method]);
  const state = (key: string, to: string) => picked[key] ?? { on: false, to };

  useEffect(() => {
    const chosen = clusters.filter((c) => state(c.key, c.to).on).map((c) => ({ values: c.values, to: state(c.key, c.to).to, rows: c.total }));
    onChange(column && chosen.length ? { op: "cluster_merge", column, method, clusters: chosen } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(picked), q.data, column, method]);

  return (
    <>
      <div className="grid gap-1.5">
        <Label htmlFor="cl-column">Column</Label>
        <Select id="cl-column" value={column} onValueChange={setColumn} options={columns.filter((c) => c.type === "VARCHAR").map((c) => ({ value: c.name, label: c.name, hint: TYPE_LABEL[c.type] }))} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="cl-method">Find values that differ by</Label>
        <Select
          id="cl-method"
          value={method}
          onValueChange={(m) => setMethod(m as ClusterMethod)}
          options={[
            { value: "fingerprint", label: "Case, spaces, punctuation" },
            { value: "typo", label: "Small typos (1–2 letters)" },
          ]}
        />
      </div>
      <div className="grid gap-2">
        <p className="text-caption text-body">Tick the groups that really mean the same thing, and choose the spelling to keep. Nothing merges unless you tick it.</p>
        {q.loading && (
          <p className="flex items-center gap-2 text-body-sm text-body">
            <Loader2 className="size-4 animate-spin" /> Looking for similar values…
          </p>
        )}
        {q.error && <p className="text-body-sm text-error-deep">{q.error}</p>}
        {q.data && clusters.length === 0 && <p className="text-body-sm text-body">No similar values found with this method.</p>}
        {clusters.map((c) => {
          const s = state(c.key, c.to);
          return (
            <div key={c.key} className="rounded-md bg-canvas-soft p-3 shadow-hairline">
              <label className="flex items-start gap-2">
                <Checkbox className="mt-0.5" checked={s.on} onCheckedChange={(on) => setPicked((p) => ({ ...p, [c.key]: { ...s, on: on === true } }))} aria-label={`Merge ${c.values.join(", ")}`} />
                <span className="flex flex-wrap gap-1">
                  {c.values.map((v) => (
                    <span key={v} className="rounded-xs bg-canvas px-1.5 font-mono text-caption leading-5 shadow-hairline">
                      <ValueText value={v} />
                    </span>
                  ))}
                </span>
              </label>
              <div className="mt-2 flex items-center gap-2 pl-6">
                <span className="shrink-0 whitespace-nowrap text-caption text-body">Keep as</span>
                <Input className="h-7 font-mono text-caption" value={s.to} onChange={(e) => setPicked((p) => ({ ...p, [c.key]: { ...s, to: e.target.value } }))} aria-label={`Keep ${c.values.map((v) => `“${v.trim()}”`).join(", ")} as`} />
                <span className="tabular shrink-0 font-mono text-caption text-body">{c.total.toLocaleString()} rows</span>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
