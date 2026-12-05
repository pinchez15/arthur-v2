"use client";
import { captureStoryResult } from "@/lib/client/story-capture";
import { useEffect, useMemo, useRef, useState } from "react";
import { DndContext, DragOverlay, PointerSensor, KeyboardSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { motion } from "motion/react";
import { BookmarkPlus, Check, Copy, Table2, Lightbulb, MoreHorizontal, Plus, Rows3, Trash2, TriangleAlert, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useWorkspace } from "@/lib/store/workspace";
import { useDataset } from "@/lib/client/use-dataset";
import { useChart } from "@/lib/client/use-chart";
import { useSql } from "@/lib/client/use-query";
import { compileFormula } from "@/lib/query/calc";
import { isNumeric, isTemporal, roleOf } from "@/lib/query/types";
import { recommend, suitability, type Recommendation } from "@/lib/analysis/recommend";
import type { ChartType, FieldRef, Worksheet } from "@/lib/model/schema";
import { ChartType as ChartTypeSchema, newId } from "@/lib/model/schema";
import { profileSql, parseProfile } from "@/lib/analysis/profile";
import { cn } from "@/lib/utils";
import { CHART_ICON, CHART_LABEL } from "./chart-icons";
import { DraggableField, FieldIcon, Shelf, type FieldItem, type ShelfId } from "./shelves";
import { ChartCanvas } from "./chart-canvas";
import { ExplainPanel, FiltersPanel, FormatPanel } from "./side-panels";
import { CalcDialog } from "./calc-dialog";
import { onRadioKeys, radioTabIndex } from "@/lib/client/radio-keys";
import { ChartNumbersDialog } from "./chart-numbers";
import { methodLine } from "@/lib/query/chart";

const SHELVES: Record<ChartType, { x: string; y: string; color: string } > = {
  bar: { x: "Category or measure", y: "Measure (or category for horizontal bars)", color: "Optional: split by" },
  stacked_bar: { x: "Category", y: "Measure to stack", color: "Required: stack by" },
  line: { x: "Date or ordered category", y: "Measure", color: "Optional: one line per" },
  area: { x: "Date or ordered category", y: "Measure", color: "Optional: one area per" },
  scatter: { x: "Number", y: "Number", color: "Optional: color by" },
  histogram: { x: "Number to bin", y: "Counted automatically", color: "Not used" },
  boxplot: { x: "Category to compare", y: "Number", color: "Not used" },
  heatmap: { x: "Category", y: "Category", color: "Optional: measure for shade (else count)" },
  map: { x: "State or country names", y: "Not used", color: "Measure for shade (else count)" },
  table: { x: "Field", y: "Field", color: "Field" },
};

export function SheetView({ worksheetId }: { worksheetId: string }) {
  const project = useWorkspace((s) => s.project)!;
  const updateWorksheet = useWorkspace((s) => s.updateWorksheet);
  const update = useWorkspace((s) => s.update);
  const duplicate = useWorkspace((s) => s.duplicateWorksheet);
  const del = useWorkspace((s) => s.deleteWorksheet);
  const addStoryPoint = useWorkspace((s) => s.addStoryPoint);
  const setView = useWorkspace((s) => s.setView);
  const w = project.worksheets.find((x) => x.id === worksheetId);
  const ds = project.datasets.find((d) => d.id === w?.datasetId);
  const compiled = useDataset(w?.datasetId ?? "");
  const chart = useChart(w);
  // A sheet named after its chart keeps following the chart until the user renames it.
  const autoTitle = chart.query?.labels.title;
  const lastAuto = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!autoTitle || !w) return;
    const prev = lastAuto.current;
    lastAuto.current = autoTitle;
    if (prev && prev !== autoTitle && w.name === prev) upd((x) => void (x.name = autoTitle));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoTitle]);
  const [dragging, setDragging] = useState<FieldItem | null>(null);
  const [calcOpen, setCalcOpen] = useState<{ id?: string } | null>(null);
  const [inspect, setInspect] = useState(false);
  const [numbers, setNumbers] = useState(false);
  const [unmatched, setUnmatched] = useState<string[]>([]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor));

  const fields: FieldItem[] = useMemo(() => {
    const cols = compiled.data?.columns ?? [];
    const calcs = (ds?.calcFields ?? []).flatMap((cf) => {
      try {
        const c = compileFormula(cf.expr, cols);
        return [{ name: cf.name, type: c.type, calc: true, aggregate: c.aggregate } as FieldItem];
      } catch {
        return [];
      }
    });
    return [...cols.map((c) => ({ ...c }) as FieldItem), ...calcs];
  }, [compiled.data, ds?.calcFields]);

  if (!w || !ds) return null;
  const upd = (fn: (x: Worksheet) => void) => updateWorksheet(w.id, fn);
  const fieldOf = (r?: FieldRef) => (r ? fields.find((f) => f.name === r.field) : undefined);

  const addTo = (shelf: ShelfId, f: FieldItem) => {
    const ref: FieldRef = { field: f.name, agg: "none", timeUnit: "none" };
    if (!f.aggregate && isNumeric(f) && shelf !== "x" && !["scatter", "boxplot", "histogram", "table"].includes(w.chart) && !(shelf === "color" && w.chart === "scatter")) ref.agg = "avg";
    if (!f.aggregate && isNumeric(f) && shelf === "x" && w.chart === "bar" && w.y && !isNumeric(fieldOf(w.y) ?? { type: "VARCHAR" })) ref.agg = "avg";
    if (isTemporal(f) && shelf === "x" && ["line", "area", "bar", "stacked_bar"].includes(w.chart)) ref.timeUnit = "month";
    upd((x) => void (x[shelf] = ref));
  };

  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null);
    const f = e.active.data.current?.field as FieldItem | undefined;
    const target = String(e.over?.id ?? "");
    if (f && target.startsWith("shelf:")) addTo(target.slice(6) as ShelfId, f);
  };

  const applyRec = (r: Recommendation) =>
    upd((x) => {
      x.chart = r.chart;
      x.x = r.x;
      x.y = r.y;
      x.color = r.color;
      if (/^Sheet \d+$/.test(x.name)) x.name = r.title;
    });

  const setChart = (c: ChartType) =>
    upd((x) => {
      x.chart = c;
      if (c === "scatter" || c === "boxplot") {
        if (x.y) x.y = { ...x.y, agg: "none" };
        if (c === "scatter" && x.x) x.x = { ...x.x, agg: "none" };
      }
      if (c === "map" && !x.geo) x.geo = "us_states";
    });

  const warn = suitability(w.chart, fieldOf(w.x), fieldOf(w.y));
  const labels = chart.query?.labels;
  const dims = fields.filter((f) => !f.aggregate && roleOf(f) === "dimension");
  const dates = fields.filter((f) => !f.aggregate && roleOf(f) === "date");
  const measures = fields.filter((f) => f.aggregate || roleOf(f) === "measure");

  return (
    <DndContext sensors={sensors} onDragStart={(e) => setDragging((e.active.data.current?.field as FieldItem) ?? null)} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-3 border-b border-hairline bg-canvas px-4 py-2">
          <input
            aria-label="Sheet name"
            value={w.name}
            onChange={(e) => upd((x) => void (x.name = e.target.value))}
            onBlur={(e) => !e.target.value.trim() && upd((x) => void (x.name = "Untitled sheet"))}
            className="h-8 min-w-[120px] max-w-[min(440px,40%)] flex-1 [field-sizing:content] rounded-sm bg-transparent px-2 text-body-sm font-medium outline-none hover:bg-canvas-soft-2 focus:bg-canvas focus:shadow-[0_0_0_1px_var(--color-hairline-strong)]"
          />
          <div className="flex items-center gap-0.5 rounded-sm bg-canvas-soft p-0.5 shadow-hairline" role="radiogroup" aria-label="Chart type" onKeyDown={onRadioKeys}>
            {ChartTypeSchema.options.map((c) => {
              const Icon = CHART_ICON[c];
              return (
                <Tooltip key={c}>
                  <TooltipTrigger asChild>
                    <button role="radio" aria-checked={w.chart === c} tabIndex={radioTabIndex(w.chart === c)} aria-label={CHART_LABEL[c]} onClick={() => setChart(c)} className={cn("relative inline-flex size-7 items-center justify-center rounded-xs transition-colors max-sm:size-11 pointer-coarse:size-11", w.chart === c ? "text-ink" : "text-body hover:text-ink")}>
                      {w.chart === c && <motion.span layoutId="chart-pick" className="absolute inset-0 rounded-xs bg-canvas shadow-2" transition={{ duration: 0.15 }} />}
                      <Icon className="relative size-3.5" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>{CHART_LABEL[c]}</TooltipContent>
                </Tooltip>
              );
            })}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Select
              size="sm"
              className="w-44"
              aria-label="Dataset"
              value={w.datasetId}
              onValueChange={(v) => upd((x) => void (x.datasetId = v))}
              options={project.datasets.map((d) => ({ value: d.id, label: d.name }))}
            />
            {/* Confirmation lives in the button itself, so nothing floats over the workbench. */}
            {project.story.some((s) => s.worksheetId === w.id) ? (
              <Button variant="secondary" size="sm" onClick={() => setView({ kind: "story" })} aria-label="In the story outline. Open it">
                <Check /> In story
              </Button>
            ) : (
              <Button variant="secondary" size="sm" disabled={!chart.query} onClick={() => void captureStoryResult(addStoryPoint({ worksheetId: w.id, title: labels?.title }))}>
                <BookmarkPlus /> Add to story
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Sheet actions">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setInspect(true)} disabled={!chart.query}>
                  <Rows3 /> Inspect the rows behind this chart
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => duplicate(w.id)}>
                  <Copy /> Duplicate sheet
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem destructive onSelect={() => del(w.id)}>
                  <Trash2 /> Delete sheet
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <div className="flex min-h-0 flex-1">
          <aside className="flex w-56 shrink-0 flex-col border-r border-hairline bg-canvas" aria-label="Fields">
            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              {[
                { title: "Categories", items: dims },
                { title: "Dates", items: dates },
                { title: "Measures", items: measures },
              ].map((g) =>
                g.items.length ? (
                  <div key={g.title} className="mb-3">
                    <p className="eyebrow px-1.5 pb-1">{g.title}</p>
                    {g.items.map((f) => (
                      <div key={f.name} className="group/f relative">
                        <DraggableField f={f} onAdd={(s) => addTo(s, f)} />
                        {f.calc && (
                          <button aria-label={`Edit ${f.name}`} onClick={() => setCalcOpen({ id: ds.calcFields.find((c) => c.name === f.name)?.id })} className="absolute right-7 top-1 hidden size-5 items-center justify-center rounded-xs text-body hover:text-ink group-hover/f:inline-flex">
                            <Pencil className="size-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : null,
              )}
            </div>
            <div className="border-t border-hairline p-2">
              <Button variant="ghost" size="sm" className="w-full justify-start" onClick={() => setCalcOpen({})}>
                <Plus /> Calculated field
              </Button>
            </div>
          </aside>

          <section className="flex min-w-0 flex-1 flex-col bg-canvas-soft">
            <div className="grid gap-1.5 border-b border-hairline bg-canvas px-4 py-3">
              <Shelf id="x" label="Columns" value={w.x} field={fieldOf(w.x)} hint={SHELVES[w.chart].x} onChange={(r) => upd((x) => void (x.x = r))} />
              <Shelf id="y" label="Rows" value={w.y} field={fieldOf(w.y)} hint={SHELVES[w.chart].y} onChange={(r) => upd((x) => void (x.y = r))} />
              <Shelf id="color" label="Color" value={w.color} field={fieldOf(w.color)} hint={SHELVES[w.chart].color} onChange={(r) => upd((x) => void (x.color = r))} />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {warn && (
                <p className="mb-3 flex items-start gap-2 rounded-md bg-warning-soft/60 px-3 py-2 text-body-sm text-warning-deep">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" /> {warn}
                </p>
              )}
              {!w.x && !w.y ? (
                <Recommendations datasetSql={compiled.data?.sql} fields={fields} onPick={applyRec} />
              ) : (
                <div className="flex h-full min-h-[420px] flex-col rounded-md bg-canvas shadow-3">
                  <header className="px-5 pt-4">
                    <h2 className="text-body-md font-semibold tracking-[-0.2px]">{labels?.title ?? w.name}</h2>
                    {w.format.subtitle && <p className="text-body-sm text-body">{w.format.subtitle}</p>}
                    {methodLine(labels, chart.values) && <p className="mt-0.5 font-mono text-caption text-body">{methodLine(labels, chart.values)}</p>}
                  </header>
                  {chart.incomplete ? (
                    <div className="grid flex-1 place-items-center p-6 text-center">
                      <p className="max-w-sm text-body-sm text-body">{chart.incomplete}.</p>
                    </div>
                  ) : (
                    <ChartCanvas w={w} chart={chart} onUnmatched={setUnmatched} className="m-3 min-h-[320px] flex-1" />
                  )}
                  <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-hairline px-5 py-2 font-mono text-caption text-body">
                    {chart.values && <span>{markCount(chart.values)}</span>}
                    {w.filters.length > 0 && <span>{w.filters.length} filter{w.filters.length === 1 ? "" : "s"} on</span>}
                    {chart.truncated && <span className="text-warning-deep">First 5,000 marks shown; filter to see the rest</span>}
                    {unmatched.length > 0 && w.chart === "map" && <span className="text-warning-deep">Not on the map: {unmatched.slice(0, 5).join(", ")}{unmatched.length > 5 ? ` +${unmatched.length - 5}` : ""}</span>}
                    {chart.ms != null && chart.ms > 0 && <span className="ml-auto">{chart.ms} ms · {project.mode === "local" ? "in this browser" : "on the server"}</span>}
                    {chart.values && chart.values.length > 0 && (
                      <Button variant="ghost" size="sm" className={cn("h-6 px-2 font-sans text-caption", !(chart.ms != null && chart.ms > 0) && "ml-auto")} onClick={() => setNumbers(true)}>
                        <Table2 className="size-3.5" /> Show the numbers
                      </Button>
                    )}
                  </footer>
                </div>
              )}
            </div>
          </section>

          <aside className="w-80 shrink-0 overflow-y-auto border-l border-hairline bg-canvas" aria-label="Chart details">
            <Tabs defaultValue="explain">
              <div className="sticky top-0 z-10 border-b border-hairline bg-canvas px-3 py-2">
                <TabsList className="w-full">
                  <TabsTrigger value="explain" className="flex-1">
                    Explain
                  </TabsTrigger>
                  <TabsTrigger value="format" className="flex-1">
                    Format
                  </TabsTrigger>
                  <TabsTrigger value="filters" className="flex-1">
                    Filters{w.filters.length > 0 && <span className="ml-1 font-mono text-caption">{w.filters.length}</span>}
                  </TabsTrigger>
                </TabsList>
              </div>
              <TabsContent value="explain">
                <ExplainPanel w={w} chart={chart} update={upd} />
              </TabsContent>
              <TabsContent value="format">
                <FormatPanel w={w} chart={chart} update={upd} />
              </TabsContent>
              <TabsContent value="filters">
                <FiltersPanel w={w} fields={fields} update={upd} />
              </TabsContent>
            </Tabs>
          </aside>
        </div>
      </div>
      <DragOverlay dropAnimation={null}>
        {dragging && (
          <span className="inline-flex h-7 items-center gap-1.5 rounded-sm bg-canvas px-2 font-mono text-caption shadow-5">
            <FieldIcon f={dragging} /> {dragging.name}
          </span>
        )}
      </DragOverlay>
      {calcOpen && compiled.data && (
        <CalcDialog
          open
          onOpenChange={(o) => !o && setCalcOpen(null)}
          columns={compiled.data.columns}
          existing={ds.calcFields.map((c) => c.name)}
          initial={ds.calcFields.find((c) => c.id === calcOpen.id)}
          onSave={(name, expr) => {
            update((p) => {
              const d = p.datasets.find((x) => x.id === ds.id)!;
              const existing = d.calcFields.find((c) => c.id === calcOpen.id);
              if (existing) Object.assign(existing, { name, expr });
              else d.calcFields.push({ id: newId("calc"), name, expr });
            });
            setCalcOpen(null);
            toast.success(`Saved ${name}`);
          }}
        />
      )}
      {inspect && <InspectDialog w={w} fields={fields} onClose={() => setInspect(false)} />}
      {numbers && chart.query && chart.values && <ChartNumbersDialog labels={chart.query.labels} values={chart.values} onClose={() => setNumbers(false)} />}
    </DndContext>
  );
}

function Recommendations({ datasetSql, fields, onPick }: { datasetSql?: string; fields: FieldItem[]; onPick: (r: Recommendation) => void }) {
  const plain = fields.filter((f) => !f.calc);
  const prof = useSql(datasetSql ? profileSql(datasetSql, plain) : null);
  const recs = useMemo(() => {
    const p = prof.data ? parseProfile(prof.data, plain) : null;
    return recommend(plain.map((f) => ({ name: f.name, type: f.type, distinct: p?.columns.find((c) => c.name === f.name)?.distinct })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prof.data, JSON.stringify(plain)]);
  return (
    <div className="mx-auto max-w-[760px] py-6">
      <p className="eyebrow flex items-center gap-1.5">
        <Lightbulb className="size-3.5" /> Suggested starting points
      </p>
      <h2 className="mt-2 text-display-sm">Drag fields onto the shelves (or use each field&rsquo;s menu), or start from one of these.</h2>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {recs.map((r, i) => {
          const Icon = CHART_ICON[r.chart];
          return (
            <button key={i} type="button" onClick={() => onPick(r)} className="flex gap-3 rounded-md bg-canvas p-4 text-left shadow-2 transition-shadow hover:shadow-4">
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-sm bg-canvas-soft-2 shadow-hairline">
                <Icon className="size-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-body-sm font-medium">{r.title}</span>
                <span className="mt-0.5 block font-mono text-caption text-body">{CHART_LABEL[r.chart]}</span>
                <span className="mt-1.5 block text-caption text-body">{r.reason}</span>
              </span>
            </button>
          );
        })}
        {recs.length === 0 && <p className="text-body-sm text-body">Add a number or category column to get suggestions.</p>}
      </div>
    </div>
  );
}

function InspectDialog({ w, fields, onClose }: { w: Worksheet; fields: FieldItem[]; onClose: () => void }) {
  const detail = fields.filter((f) => !f.aggregate).map((f) => ({ field: f.name, agg: "none" as const, timeUnit: "none" as const }));
  const tw: Worksheet = { ...w, chart: "table", x: undefined, y: undefined, color: undefined, detail, format: { ...w.format, title: undefined } };
  const chart = useChart(tw);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-5xl">
        <DialogHeader>
          <DialogTitle>Rows behind this chart</DialogTitle>
          <DialogDescription>{w.filters.length ? `With this sheet's ${w.filters.length} filter${w.filters.length === 1 ? "" : "s"} applied. ` : ""}First 1,000 rows.</DialogDescription>
        </DialogHeader>
        <ChartCanvas w={tw} chart={chart} className="max-h-[60vh]" />
      </DialogContent>
    </Dialog>
  );
}

/** "11 boxes · 5 outlier points" for box plots; "11 marks" otherwise. */
function markCount(values: Record<string, unknown>[]): string {
  const boxes = values.filter((v) => v.kind === "box").length;
  const outliers = values.filter((v) => v.kind === "outlier").length;
  if (boxes || outliers) return [`${boxes.toLocaleString()} box${boxes === 1 ? "" : "es"}`, outliers ? `${outliers.toLocaleString()} outlier point${outliers === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ");
  return `${values.length.toLocaleString()} mark${values.length === 1 ? "" : "s"}`;
}
