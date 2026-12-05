"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { friendlyError, useSql } from "@/lib/client/use-query";
import { useWorkspace } from "@/lib/store/workspace";
import type { CompiledDataset } from "@/lib/query/pipeline";
import { ident, RID } from "@/lib/query/sql";
import { isNumeric, TYPE_LABEL } from "@/lib/query/types";
import type { Cell } from "@/lib/engine/result";
import { cn, formatCount } from "@/lib/utils";

const PAGE = 200;
const ROW_H = 30;

/** Pages kept in memory (PAGE rows each); pages scrolled far away are refetched if revisited. */
const MAX_PAGES = 12;
/**
 * Rows in one scrollable window. Browsers cap an element's height (Chrome ≈ 33.5M px), so 10M rows
 * at 30 px can't be one scroll range; 500,000 rows is 15M px. A multiple of PAGE.
 */
const WINDOW = 500_000;

export function GridTab({ compiled }: { compiled: CompiledDataset | null }) {
  const engine = useWorkspace((s) => s.engine);
  const [sort, setSort] = useState<{ col: string; dir: "asc" | "desc" } | null>(null);
  const count = useSql(compiled ? `SELECT count(*) FROM (${compiled.sql})` : null);
  const total = Number(count.data?.rows[0]?.[0] ?? 0);
  const pages = useRef(new Map<number, Cell[][]>());
  const loading = useRef(new Set<number>());
  const failed = useRef(new Set<number>());
  const [, force] = useState(0);
  const parent = useRef<HTMLDivElement>(null);
  const [win, setWin] = useState(0);
  const winStart = win * WINDOW;
  const winCount = Math.max(0, Math.min(WINDOW, total - winStart));
  const windows = Math.max(1, Math.ceil(total / WINDOW));
  /** A row to bring into view once its window has rendered. */
  const pendingRow = useRef<number | null>(null);

  const order = sort ? `${ident(sort.col)} ${sort.dir.toUpperCase()} NULLS LAST, ${ident(RID)}` : ident(RID);
  const baseRef = useRef<string | null>(null);
  const base = compiled ? `SELECT ${compiled.columns.map((c) => ident(c.name)).join(", ")} FROM (${compiled.sql}) __g ORDER BY ${order}` : null;

  useEffect(() => {
    baseRef.current = base;
    pages.current = new Map();
    loading.current = new Set();
    failed.current = new Set();
    force((n) => n + 1);
    setWin(0);
    parent.current?.scrollTo({ top: 0 });
  }, [base]);

  const [active, setActive] = useState<{ r: number; c: number }>({ r: -1, c: 0 });
  const [focused, setFocused] = useState(false);
  const [atRight, setAtRight] = useState(false);
  useEffect(() => {
    const el = parent.current;
    if (!el) return;
    const measure = () => setAtRight(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  });
  const rows = useVirtualizer({ count: winCount, getScrollElement: () => parent.current, estimateSize: () => ROW_H, overscan: 20 });
  const items = rows.getVirtualItems();
  /** Shows absolute row `r` (0-based), switching window if needed. */
  const reveal = (r: number, align: "auto" | "start" = "auto") => {
    const w = Math.floor(r / WINDOW);
    if (w !== win) {
      pendingRow.current = r;
      setWin(w);
    } else rows.scrollToIndex(r - winStart, { align });
  };
  useEffect(() => {
    if (pendingRow.current === null) return;
    const r = pendingRow.current;
    pendingRow.current = null;
    rows.scrollToIndex(r - winStart, { align: "start" });
  }, [win, winStart, rows]);

  useEffect(() => {
    if (!base || !engine || !items.length) return;
    const need = new Set(items.map((i) => Math.floor((winStart + i.index) / PAGE)));
    for (const p of need) {
      if (pages.current.has(p) || loading.current.has(p) || failed.current.has(p)) continue;
      loading.current.add(p);
      const myBase = base;
      engine.query(`${base} LIMIT ${PAGE} OFFSET ${p * PAGE}`).then(
        (r) => {
          if (myBase !== baseRef.current) return;
          pages.current.set(p, r.rows);
          loading.current.delete(p);
          // Keep memory flat however far the student scrolls: drop the pages furthest from this one.
          if (pages.current.size > MAX_PAGES)
            for (const k of [...pages.current.keys()].sort((a, b) => Math.abs(b - p) - Math.abs(a - p)).slice(0, pages.current.size - MAX_PAGES)) pages.current.delete(k);
          force((n) => n + 1);
        },
        () => {
          // Don't retry in a loop; mark the page so its rows say what happened.
          loading.current.delete(p);
          failed.current.add(p);
          force((n) => n + 1);
        },
      );
    }
  }, [items, base, engine, winStart]);

  const widths = useMemo(() => compiled?.columns.map((c) => {
        // Wide enough for the full header (mono 12 px ≈ 7.3 px a character, plus the sort icon), within reason.
        const base = isNumeric(c) || c.type === "DATE" ? 120 : 180;
        return Math.min(280, Math.max(base, Math.ceil(c.name.length * 7.3) + 44));
      }) ?? [], [compiled]);
  if (!compiled) return null;
  // The row-number column fits the largest row number (mono 12 px ≈ 7.3 px a character, plus padding).
  const rh = Math.max(64, Math.ceil(formatCount(total).length * 7.3) + 20);
  const width = rh + widths.reduce((a, b) => a + b, 0);

  const toggle = (col: string) => setSort((s) => (!s || s.col !== col ? { col, dir: "asc" } : s.dir === "asc" ? { col, dir: "desc" } : null));
  const ncols = compiled.columns.length;

  // ARIA grid keyboard model: the grid is one tab stop; arrows move the active cell (row -1 is the header).
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const page = Math.max(1, Math.floor((parent.current?.clientHeight ?? 300) / ROW_H) - 2);
    const { r, c } = active;
    let next: { r: number; c: number } | null = null;
    switch (e.key) {
      case "ArrowDown": next = { r: Math.min(total - 1, r + 1), c }; break;
      case "ArrowUp": next = { r: Math.max(-1, r - 1), c }; break;
      case "ArrowRight": next = { r, c: Math.min(ncols - 1, c + 1) }; break;
      case "ArrowLeft": next = { r, c: Math.max(0, c - 1) }; break;
      case "PageDown": next = { r: Math.min(total - 1, r + page), c }; break;
      case "PageUp": next = { r: Math.max(-1, r - page), c }; break;
      case "Home": next = e.ctrlKey || e.metaKey ? { r: -1, c: 0 } : { r, c: 0 }; break;
      case "End": next = e.ctrlKey || e.metaKey ? { r: total - 1, c: ncols - 1 } : { r, c: ncols - 1 }; break;
      case "Enter":
      case " ":
        if (r === -1) {
          e.preventDefault();
          toggle(compiled.columns[c]!.name);
        }
        return;
      default:
        return;
    }
    e.preventDefault();
    setActive(next);
    if (next.r >= 0) reveal(next.r);
    const el = parent.current;
    if (el) {
      const left = rh + widths.slice(0, next.c).reduce((a, b) => a + b, 0);
      const right = left + widths[next.c]!;
      if (left - rh < el.scrollLeft) el.scrollLeft = left - rh;
      else if (right > el.scrollLeft + el.clientWidth) el.scrollLeft = right - el.clientWidth;
    }
  };
  const activeId = active.r === -1 ? `gh-${active.c}` : `gc-${active.r}-${active.c}`;
  const activeRow = active.r >= 0 ? pages.current.get(Math.floor(active.r / PAGE))?.[active.r % PAGE] : undefined;
  const activeValue = activeRow?.[active.c];
  const fmtCell = (v: unknown) => (v === null ? "blank" : typeof v === "number" ? v.toLocaleString(undefined, { maximumFractionDigits: 6 }) : String(v));

  return (
    <div className="flex h-full flex-col bg-canvas">
      <div className="relative min-h-0 flex-1">
      <div
        ref={parent}
        className="h-full overflow-auto outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--color-link)]"
        role="grid"
        aria-label={`Rows of the dataset, ${formatCount(total)} rows and ${ncols} columns. Use arrow keys to move between cells.`}
        aria-rowcount={total + 1}
        aria-colcount={ncols + 1}
        tabIndex={0}
        // Only point at a cell that is mounted; a row scrolled out of the window isn't in the DOM.
        aria-activedescendant={focused && (active.r === -1 || items.some((i) => winStart + i.index === active.r)) ? activeId : undefined}
        onKeyDown={onKey}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onScroll={(e) => setAtRight(e.currentTarget.scrollLeft + e.currentTarget.clientWidth >= e.currentTarget.scrollWidth - 2)}
      >
        <div style={{ width, minWidth: "100%" }}>
          <div className="sticky top-0 z-10 flex border-b border-hairline bg-canvas-soft" role="row">
            <div style={{ width: rh }} className="sticky left-0 shrink-0 border-r border-hairline bg-canvas-soft px-2 py-1.5 text-right font-mono text-caption text-body" role="columnheader">
              #
            </div>
            {compiled.columns.map((c, i) => {
              const active = sort?.col === c.name;
              return (
                <div
                  key={c.name}
                  id={`gh-${i}`}
                  role="columnheader"
                  aria-colindex={i + 2}
                  aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"}
                  onClick={() => (toggle(c.name), setActive({ r: -1, c: i }))}
                  style={{ width: widths[i] }}
                  title={`${c.name} · ${TYPE_LABEL[c.type]} · click or press Enter to sort (view only)`}
                  className={cn("group flex shrink-0 cursor-pointer items-center gap-1 border-r border-hairline px-2 py-1.5 text-left hover:bg-canvas-soft-2", focused && activeId === `gh-${i}` && "shadow-[inset_0_0_0_2px_var(--color-link)]")}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-caption font-medium text-ink">{c.name}</span>
                    <span className="block font-mono text-[11px] leading-4 text-body">{TYPE_LABEL[c.type]}</span>
                  </span>
                  {active ? sort!.dir === "asc" ? <ArrowUp className="size-3.5" aria-hidden /> : <ArrowDown className="size-3.5" aria-hidden /> : <ArrowUpDown className="size-3.5 text-body opacity-60 group-hover:opacity-100" aria-hidden />}
                </div>
              );
            })}
          </div>
          <div style={{ height: rows.getTotalSize(), position: "relative" }}>
            {items.map((vi) => {
              const at = winStart + vi.index;
              const pageNo = Math.floor(at / PAGE);
              const row = pages.current.get(pageNo)?.[at % PAGE];
              if (row === undefined && failed.current.has(pageNo))
                return (
                  <div key={vi.key} role="row" aria-rowindex={at + 2} className="absolute left-0 flex w-full items-center border-b border-hairline/70 bg-error-soft/30" style={{ height: ROW_H, transform: `translateY(${vi.start}px)` }}>
                    <div role="rowheader" aria-colindex={1} style={{ width: rh }} className="tabular sticky left-0 shrink-0 border-r border-hairline bg-canvas px-2 text-right font-mono text-caption leading-[30px] text-body">{formatCount(at + 1)}</div>
                    {/* One message per failed page, on its first visible row, with a retry. */}
                    <div id={`gc-${at}-0`} role="gridcell" aria-colindex={2} aria-colspan={ncols} style={{ left: rh }} className="sticky flex items-center gap-3 px-3 text-caption text-error-deep">
                      {at % PAGE === 0 || vi.index === items[0]?.index ? (
                        <>
                          Rows {formatCount(pageNo * PAGE + 1)}&ndash;{formatCount(Math.min(total, (pageNo + 1) * PAGE))} couldn&rsquo;t be loaded.
                          <button type="button" className="rounded-xs px-1 font-medium text-ink underline underline-offset-2 hover:bg-canvas-soft-2" onClick={() => (failed.current.delete(pageNo), force((n) => n + 1))}>
                            Try again
                          </button>
                        </>
                      ) : null}
                    </div>
                  </div>
                );
              return (
                <div key={vi.key} role="row" aria-rowindex={at + 2} className="absolute left-0 flex w-full border-b border-hairline/70 hover:bg-canvas-soft" style={{ height: ROW_H, transform: `translateY(${vi.start}px)` }}>
                  <div role="rowheader" aria-colindex={1} style={{ width: rh }} className="tabular sticky left-0 shrink-0 border-r border-hairline bg-canvas px-2 text-right font-mono text-caption leading-[30px] text-body">{formatCount(at + 1)}</div>
                  {compiled.columns.map((c, j) => {
                    const v = row?.[j];
                    const num = isNumeric(c);
                    return (
                      <div
                        key={c.name}
                        id={`gc-${at}-${j}`}
                        role="gridcell"
                        aria-colindex={j + 2}
                        onClick={() => setActive({ r: at, c: j })}
                        title={row && v !== undefined ? fmtCell(v) : undefined}
                        style={{ width: widths[j] }}
                        className={cn("shrink-0 truncate border-r border-hairline/70 px-2", num ? "tabular text-right font-mono text-caption" : "text-body-sm", "leading-[30px]", focused && activeId === `gc-${at}-${j}` && "shadow-[inset_0_0_0_2px_var(--color-link)]")}
                      >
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
      {!atRight && <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-black/[0.06] to-transparent" />}
      </div>
      <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-x-4 border-t border-hairline bg-canvas-soft px-4 py-1 font-mono text-caption text-body" aria-live="polite">
        <span className={count.error ? "text-error-deep" : undefined}>{count.loading ? "Counting…" : count.error ? `Couldn’t count the rows (${friendlyError(count.error)}) · ${ncols} columns` : `${formatCount(total)} rows · ${ncols} columns`}</span>
        {focused && active.r >= 0 && activeRow && (
          <span className="min-w-0 basis-full break-words text-ink">
            Row {formatCount(active.r + 1)} · {compiled.columns[active.c]!.name}: {fmtCell(activeValue)}
          </span>
        )}
        {!atRight && !focused && <span>More columns to the right →</span>}
        {windows > 1 && <RowWindow start={winStart} count={winCount} total={total} onGo={(r) => (setActive((a) => ({ r, c: Math.max(0, a.c) })), reveal(r, "start"))} />}
        <span>{sort ? `Sorted by ${sort.col} (${sort.dir === "asc" ? "low → high" : "high → low"}), ties in file order` : "File order"}</span>
        <span className="ml-auto">Sorting here is for viewing only; it doesn&rsquo;t change the data.</span>
      </div>
    </div>
  );
}

/** For tables larger than one scroll window: which rows are shown, the neighbouring windows, and a jump to any row. */
function RowWindow({ start, count, total, onGo }: { start: number; count: number; total: number; onGo: (row: number) => void }) {
  const [value, setValue] = useState("");
  const go = () => {
    const n = Number(value.replace(/[,\s]/g, ""));
    if (Number.isInteger(n) && n >= 1 && n <= total) onGo(n - 1);
  };
  const btn = "rounded-xs px-1.5 font-sans text-ink underline-offset-2 hover:bg-canvas-soft-2 hover:underline disabled:text-body disabled:no-underline disabled:opacity-60 max-sm:min-h-11 pointer-coarse:min-h-11";
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span>Showing rows {formatCount(start + 1)}&ndash;{formatCount(start + count)}</span>
      <button type="button" className={btn} disabled={start === 0} onClick={() => onGo(Math.max(0, start - WINDOW))}>
        Previous {formatCount(WINDOW)}
      </button>
      <button type="button" className={btn} disabled={start + count >= total} onClick={() => onGo(start + WINDOW)}>
        Next {formatCount(Math.min(WINDOW, total - start - count))}
      </button>
      <form className="flex items-center gap-1" onSubmit={(e) => (e.preventDefault(), go())}>
        <label htmlFor="grid-go-row" className="font-sans">Go to row</label>
        <input id="grid-go-row" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} placeholder={formatCount(total)} className="h-6 w-28 rounded-xs bg-canvas px-1.5 text-ink shadow-hairline outline-none focus-visible:outline-2 focus-visible:outline-link max-sm:h-11 pointer-coarse:h-11" />
      </form>
    </span>
  );
}
