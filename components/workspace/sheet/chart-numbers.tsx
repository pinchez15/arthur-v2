"use client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { methodLine, type ChartLabels } from "@/lib/query/chart";
import { cn } from "@/lib/utils";

/** The values each mark encodes, as a table: the keyboard and screen-reader path to what tooltips show. */
export function ChartNumbersDialog({ labels, values, onClose }: { labels: ChartLabels; values: Record<string, unknown>[]; onClose: () => void }) {
  const NAMES: Record<string, string> = { x: labels.xTitle || "Group", y: labels.yTitle || "Value", c: labels.colorTitle ?? "Color", x2: "To", lo: "Lower whisker", q1: "25th percentile", med: "Median", q3: "75th percentile", hi: "Upper whisker", n: "Rows with a value", nb: "Blank, left out", nout: "Outliers" };
  const rows = values.filter((v) => v.kind == null || v.kind === "box").slice(0, 1000);
  const outliers = values.filter((v) => v.kind === "outlier");
  const keys = Object.keys(rows[0] ?? {}).filter((k) => k !== "kind" && k !== "nout" && !(k === "y" && outliers.length) && rows.some((v) => v[k] != null));
  const fmt = (v: unknown) => (v == null ? "blank" : typeof v === "number" ? v.toLocaleString(undefined, { maximumFractionDigits: 4 }) : String(v));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>The numbers behind this chart</DialogTitle>
          <DialogDescription>{methodLine(labels, values) ?? labels.title}. One row per {outliers.length ? "box" : "mark"}{outliers.length ? "; outlier points are listed after the table" : ""}.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-auto rounded-sm shadow-hairline outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--color-link)]" tabIndex={0} role="region" aria-label="Values table, scrollable">
          <table className="w-full border-collapse text-body-sm">
            <caption className="sr-only">{labels.title}</caption>
            <thead className="sticky top-0 bg-canvas-soft">
              <tr>
                {keys.map((k) => (
                  <th key={k} scope="col" className={cn("border-b border-hairline px-3 py-2 text-left font-mono text-caption font-medium", typeof values[0]?.[k] === "number" && "text-right")}>
                    {NAMES[k] ?? k}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="even:bg-canvas-soft/60">
                  {keys.map((k, j) =>
                    j === 0 ? (
                      <th key={k} scope="row" className="border-b border-hairline/70 px-3 py-1.5 text-left font-normal">
                        {fmt(r[k])}
                      </th>
                    ) : (
                      <td key={k} className={cn("border-b border-hairline/70 px-3 py-1.5", typeof r[k] === "number" ? "tabular text-right font-mono text-caption" : "", r[k] == null && "text-body")}>
                        {fmt(r[k])}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {outliers.length > 0 && (
          <div className="text-body-sm">
            <h3 className="font-medium">Outlier points ({outliers.length.toLocaleString()} drawn)</h3>
            <ul className="mt-1 grid max-h-40 gap-0.5 overflow-auto rounded-xs outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--color-link)]" tabIndex={0} aria-label="Outlier points, scrollable">
              {Object.entries(Object.groupBy(outliers, (o) => fmt(o.x))).map(([g, os]) => (
                <li key={g}>
                  <span className="text-body">{g}:</span> <span className="tabular font-mono text-caption">{os!.map((o) => fmt(o.y)).join(", ")}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
