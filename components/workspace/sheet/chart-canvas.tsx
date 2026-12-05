"use client";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { animate } from "motion/react";
import type { View } from "vega";
import type { Worksheet } from "@/lib/model/schema";
import { buildSpec, renderChart } from "@/lib/chart/render";
import type { ChartState } from "@/lib/client/use-chart";
import { cn } from "@/lib/utils";

export function ChartCanvas({ w, chart, className, onUnmatched }: { w: Worksheet; chart: ChartState; className?: string; onUnmatched?: (names: string[]) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const view = useRef<View | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !chart.query || !chart.values || w.chart === "table") return;
    let cancelled = false;
    (async () => {
      try {
        const built = await buildSpec(chart.query!, w, chart.values!);
        if (cancelled) return;
        // Render the new chart in a fresh layer under the old one, then crossfade (150 ms), so the
        // canvas never flashes empty when the chart type or data changes.
        const next = document.createElement("div");
        next.className = "absolute inset-0 opacity-0";
        el.appendChild(next);
        const nextView = await renderChart(next, built);
        if (cancelled) {
          nextView.finalize();
          next.remove();
          return;
        }
        const prev = [...el.children].filter((c) => c !== next) as HTMLElement[];
        const prevView = view.current;
        view.current = nextView;
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches || prev.length === 0;
        const finish = () => {
          prevView?.finalize();
          prev.forEach((c) => c.remove());
        };
        if (reduce) {
          next.style.opacity = "1";
          finish();
        } else {
          const t = { duration: 0.15, ease: "easeOut" } as const;
          prev.forEach((c) => void animate(c, { opacity: 0 }, t));
          void animate(next, { opacity: 1 }, t).then(finish);
        }
        onUnmatched?.(built.unmatched);
        setRenderError(null);
      } catch (e) {
        if (!cancelled) setRenderError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // Keyed on content: the store clones the project on every edit, so object identity changes even
    // when only the notes do, and re-rendering Vega on each keystroke is expensive.
  }, [chart.query, chart.values, JSON.stringify(w.format), w.chart, w.geo]);

  useEffect(
    () => () => {
      view.current?.finalize();
    },
    [],
  );

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => view.current?.resize().runAsync());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (w.chart === "table") return <TableChart chart={chart} className={className} />;

  return (
    <div className={cn("relative", className)}>
      <div ref={ref} className="absolute inset-0 [&_svg]:overflow-visible" role="img" aria-label={chart.query?.labels.aggregation ?? chart.query?.labels.title ?? "Chart"} />
      {chart.loading && !chart.values && (
        <div className="absolute inset-0 grid place-items-center bg-canvas/70">
          <Loader2 className="size-5 animate-spin text-body" />
        </div>
      )}
      {(chart.error || renderError) && (
        <div className="absolute inset-0 grid place-items-center p-6">
          <p className="flex max-w-md items-start gap-2 rounded-md bg-error-soft/50 p-4 text-body-sm text-error-deep" role="alert">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {chart.error ?? renderError}
          </p>
        </div>
      )}
      {chart.values && chart.values.length === 0 && !chart.error && (
        <div className="absolute inset-0 grid place-items-center">
          <p className="text-body-sm text-body">No rows match. Check the filters.</p>
        </div>
      )}
    </div>
  );
}

function TableChart({ chart, className }: { chart: ChartState; className?: string }) {
  const cols = (chart.query?.spec.columns ?? []) as { key: string; numeric: boolean; title: string }[];
  if (!chart.values) return <div className={cn("grid place-items-center", className)}>{chart.loading && <Loader2 className="size-5 animate-spin text-body" />}</div>;
  return (
    <div className={cn("overflow-auto rounded-md shadow-hairline", className)}>
      <table className="w-full border-collapse text-body-sm">
        <thead className="sticky top-0 bg-canvas-soft">
          <tr>
            {cols.map((c) => (
              <th key={c.key} className={cn("border-b border-hairline px-3 py-2 font-mono text-caption font-medium text-body", c.numeric ? "text-right" : "text-left")}>
                {c.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {chart.values.map((r, i) => (
            <tr key={i} className="border-b border-hairline/70 last:border-0">
              {cols.map((c) => {
                const v = r[c.key];
                return (
                  <td key={c.key} className={cn("px-3 py-1.5", c.numeric && "tabular text-right font-mono text-caption")}>
                    {v == null ? <span className="font-mono text-caption text-body">blank</span> : typeof v === "number" ? v.toLocaleString(undefined, { maximumFractionDigits: 4 }) : String(v)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
