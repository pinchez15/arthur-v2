"use client";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { Calendar, ChevronDown, Hash, Sigma, Type, X, ToggleLeft, FunctionSquare } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { Aggregate, Column, FieldRef, TimeUnit } from "@/lib/model/schema";
import { isNumeric, isTemporal } from "@/lib/query/types";
import { cn } from "@/lib/utils";

export type ShelfId = "x" | "y" | "color";
export interface FieldItem extends Column {
  calc?: boolean;
  aggregate?: boolean;
}

export const AGG_OPTIONS: { value: Aggregate; label: string; numeric: boolean }[] = [
  { value: "none", label: "No summary (each row)", numeric: false },
  { value: "count", label: "Count", numeric: false },
  { value: "count_distinct", label: "Count distinct", numeric: false },
  { value: "sum", label: "Sum", numeric: true },
  { value: "avg", label: "Average", numeric: true },
  { value: "median", label: "Median", numeric: true },
  { value: "min", label: "Minimum", numeric: true },
  { value: "max", label: "Maximum", numeric: true },
];
const AGG_SHORT: Record<Aggregate, string> = { none: "", count: "COUNT", count_distinct: "DISTINCT", sum: "SUM", avg: "AVG", median: "MEDIAN", min: "MIN", max: "MAX" };
const TIME_OPTIONS: { value: TimeUnit; label: string }[] = [
  { value: "none", label: "Exact date" },
  { value: "year", label: "Year" },
  { value: "quarter", label: "Quarter" },
  { value: "month", label: "Month" },
  { value: "week", label: "Week" },
  { value: "day", label: "Day" },
];

export function FieldIcon({ f, className }: { f: FieldItem; className?: string }) {
  const I = f.calc ? FunctionSquare : isTemporal(f) ? Calendar : isNumeric(f) ? Hash : f.type === "BOOLEAN" ? ToggleLeft : Type;
  return <I className={cn("size-3.5 shrink-0", isNumeric(f) || f.aggregate ? "text-link-deep" : "text-body", className)} />;
}

export function DraggableField({ f, onAdd }: { f: FieldItem; onAdd: (shelf: ShelfId) => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `field:${f.name}`, data: { field: f } });
  return (
    <div ref={setNodeRef} className={cn("group flex h-7 items-center gap-1.5 rounded-sm px-1.5 hover:bg-canvas-soft-2", isDragging && "opacity-40")}>
      <button {...listeners} {...attributes} className="flex min-w-0 flex-1 cursor-grab items-center gap-1.5 text-left active:cursor-grabbing" aria-label={`Drag ${f.name}`}>
        <FieldIcon f={f} />
        <span className="truncate font-mono text-caption text-ink">{f.name}</span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="inline-flex size-6 items-center justify-center rounded-xs text-body opacity-60 hover:bg-canvas hover:text-ink hover:opacity-100 focus-visible:opacity-100 group-hover:opacity-100" aria-label={`Add ${f.name} to a shelf`} title="Add to shelf">
            <ChevronDown className="size-3" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>Add {f.name} to</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => onAdd("x")}>Columns (x)</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onAdd("y")}>Rows (y)</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onAdd("color")}>Color</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function Shelf({ id, label, value, field, onChange, hint }: { id: ShelfId; label: string; value?: FieldRef; field?: FieldItem; onChange: (r: FieldRef | undefined) => void; hint: string }) {
  const { setNodeRef, isOver, active } = useDroppable({ id: `shelf:${id}` });
  const numeric = field ? isNumeric(field) : false;
  const temporal = field ? isTemporal(field) : false;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="w-[68px] shrink-0 font-mono text-caption text-body">{label}</span>
      <div
        ref={setNodeRef}
        className={cn(
          "flex h-8 min-w-0 flex-1 items-center rounded-sm px-1 transition-shadow",
          isOver ? "bg-link-bg-soft/50 shadow-[inset_0_0_0_1px_var(--color-link)]" : active ? "shadow-[inset_0_0_0_1px_var(--color-hairline-strong)]" : "bg-canvas-soft shadow-[inset_0_0_0_1px_var(--color-hairline)]",
        )}
      >
        {value && field ? (
          <span className={cn("inline-flex h-7 max-w-full items-center gap-1 rounded-xs pl-1.5 pr-0.5 text-caption shadow-hairline", numeric || field.aggregate ? "bg-link-bg-soft/70 text-link-deep" : "bg-canvas text-ink")}>
            <FieldIcon f={field} className="text-current" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="inline-flex h-6 min-w-0 items-center gap-1 rounded-xs px-1 font-mono hover:bg-canvas-soft-2/60" aria-label={`Options for ${value.field}: summary and grouping`}>
                  {value.agg !== "none" && <span className="font-medium">{AGG_SHORT[value.agg]}(</span>}
                  <span className="truncate">{value.field}</span>
                  {value.agg !== "none" && <span className="font-medium">)</span>}
                  {value.timeUnit !== "none" && <span className="text-body">· {value.timeUnit}</span>}
                  <ChevronDown className="size-3 shrink-0 opacity-70" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {!field.aggregate && (
                  <>
                    <DropdownMenuLabel>Summarize as</DropdownMenuLabel>
                    {AGG_OPTIONS.filter((o) => !o.numeric || numeric).map((o) => (
                      <DropdownMenuItem key={o.value} onSelect={() => onChange({ ...value, agg: o.value })} className={cn(value.agg === o.value && "font-medium")}>
                        {o.label}
                      </DropdownMenuItem>
                    ))}
                  </>
                )}
                {temporal && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>Group dates by</DropdownMenuLabel>
                    {TIME_OPTIONS.map((o) => (
                      <DropdownMenuItem key={o.value} onSelect={() => onChange({ ...value, timeUnit: o.value })} className={cn(value.timeUnit === o.value && "font-medium")}>
                        {o.label}
                      </DropdownMenuItem>
                    ))}
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <button type="button" onClick={() => onChange(undefined)} className="inline-flex size-6 items-center justify-center rounded-xs hover:bg-canvas-soft-2" aria-label={`Remove ${value.field} from ${label}`} title="Remove">
              <X className="size-3" />
            </button>
          </span>
        ) : (
          <span className="truncate px-1.5 text-caption text-body">{hint}</span>
        )}
      </div>
    </div>
  );
}

export { Sigma };
