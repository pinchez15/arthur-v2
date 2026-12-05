"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useSql } from "@/lib/client/use-query";
import { useWorkspace } from "@/lib/store/workspace";
import type { CompiledDataset } from "@/lib/query/pipeline";
import { ident, RID } from "@/lib/query/sql";
import { isNumeric, TYPE_LABEL } from "@/lib/query/types";
import type { Cell } from "@/lib/engine/result";
import { cn, formatCount } from "@/lib/utils";

const PAGE = 200;
const ROW_H = 30;

export function GridTab({ compiled }: { compiled: CompiledDataset | null }) {
  const engine = useWorkspace((s) => s.engine);
  const [sort, setSort] = useState<{ col: string; dir: "asc" | "desc" } | null>(null);
  const count = useSql(compiled ? `SELECT count(*) FROM (${compiled.sql})` : null);
  const total = Number(count.data?.rows[0]?.[0] ?? 0);
  const pages = useRef(new Map<number, Cell[][]>());
  const loading = useRef(new Set<number>());
  const [, force] = useState(0);
  const parent = useRef<HTMLDivElement>(null);

  const order = sort ? `${ident(sort.col)} ${sort.dir.toUpperCase()} NULLS LAST, ${ident(RID)}` : ident(RID);
  const baseRef = useRef<string | null>(null);
  const base = compiled ? `SELECT ${compiled.columns.map((c) => ident(c.name)).join(", ")} FROM (${compiled.sql}) __g ORDER BY ${order}` : null;

  useEffect(() => {
    baseRef.current = base;
    pages.current = new Map();
    loading.current = new Set();
    force((n) => n + 1);
    parent.current?.scrollTo({ top: 0 });
  }, [base]);

  const rows = useVirtualizer({ count: total, getScrollElement: () => parent.current, estimateSize: () => ROW_H, overscan: 20 });
  const items = rows.getVirtualItems();

  useEffect(() => {
    if (!base || !engine || !items.length) return;
    const need = new Set(items.map((i) => Math.floor(i.index / PAGE)));
    for (const p of need) {
      if (pages.current.has(p) || loading.current.has(p)) continue;
      loading.current.add(p);
      const myBase = base;
      engine.query(`${base} LIMIT ${PAGE} OFFSET ${p * PAGE}`).then(
        (r) => {
          if (myBase !== baseRef.current) return;
          pages.current.set(p, r.rows);
          loading.current.delete(p);
          force((n) => n + 1);
        },
        () => loading.current.delete(p),
      );
    }
  }, [items, base, engine]);

  const widths = useMemo(() => compiled?.columns.map((c) => (isNumeric(c) ? 120 : c.type === "DATE" ? 120 : 180)) ?? [], [compiled]);
  if (!compiled) return null;
  const width = 64 + widths.reduce((a, b) => a + b, 0);

  const toggle = (col: string) => setSort((s) => (!s || s.col !== col ? { col, dir: "asc" } : s.dir === "asc" ? { col, dir: "desc" } : null));

  return (
    <div className="flex h-full flex-col bg-canvas">
      <div ref={parent} className="min-h-0 flex-1 overflow-auto" role="grid" aria-rowcount={total + 1} aria-colcount={compiled.columns.length + 1}>
        <div style={{ width, minWidth: "100%" }}>
          <div className="sticky top-0 z-10 flex border-b border-hairline bg-canvas-soft" role="row">
            <div className="sticky left-0 w-16 shrink-0 border-r border-hairline bg-canvas-soft px-2 py-1.5 text-right font-mono text-caption text-body" role="columnheader">
              #
            </div>
            {compiled.columns.map((c, i) => {
              const active = sort?.col === c.name;
              return (
                <button
                  key={c.name}
                  role="columnheader"
                  aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"}
                  onClick={() => toggle(c.name)}
                  style={{ width: widths[i] }}
                  className="group flex shrink-0 items-center gap-1 border-r border-hairline px-2 py-1.5 text-left hover:bg-canvas-soft-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-caption font-medium text-ink">{c.name}</span>
                    <span className="block font-mono text-[11px] leading-4 text-body">{TYPE_LABEL[c.type]}</span>
                  </span>
                  {active ? sort!.dir === "asc" ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" /> : <ArrowUpDown className="size-3.5 text-body opacity-0 group-hover:opacity-100" />}
                </button>
              );
            })}
          </div>
          <div style={{ height: rows.getTotalSize(), position: "relative" }}>
            {items.map((vi) => {
              const row = pages.current.get(Math.floor(vi.index / PAGE))?.[vi.index % PAGE];
              return (
                <div key={vi.key} role="row" aria-rowindex={vi.index + 2} className="absolute left-0 flex w-full border-b border-hairline/70 hover:bg-canvas-soft" style={{ height: ROW_H, transform: `translateY(${vi.start}px)` }}>
                  <div className="tabular sticky left-0 w-16 shrink-0 border-r border-hairline bg-canvas px-2 text-right font-mono text-caption leading-[30px] text-body">{vi.index + 1}</div>
                  {compiled.columns.map((c, j) => {
                    const v = row?.[j];
                    const num = isNumeric(c);
                    return (
                      <div key={c.name} role="gridcell" style={{ width: widths[j] }} className={cn("shrink-0 truncate border-r border-hairline/70 px-2 leading-[30px]", num ? "tabular text-right font-mono text-caption" : "text-body-sm")}>
                        {row === undefined ? <span className="inline-block h-2.5 w-2/3 animate-pulse rounded-xs bg-canvas-soft-2 align-middle" /> : v === null ? <span className="font-mono text-caption text-body">blank</span> : typeof v === "number" ? v.toLocaleString(undefined, { maximumFractionDigits: 6 }) : String(v)}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div className="flex h-8 shrink-0 items-center gap-4 border-t border-hairline bg-canvas-soft px-4 font-mono text-caption text-body">
        <span>{count.loading ? "Counting…" : `${formatCount(total)} rows`}</span>
        <span>{sort ? `Sorted by ${sort.col} (${sort.dir === "asc" ? "low → high" : "high → low"}), ties in file order` : "File order"}</span>
        <span className="ml-auto">Sorting here is for viewing only; it doesn&rsquo;t change the data.</span>
      </div>
    </div>
  );
}
