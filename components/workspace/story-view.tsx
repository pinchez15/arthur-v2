"use client";
import { captureStoryResult } from "@/lib/client/story-capture";
import type { ChartState } from "@/lib/client/use-chart";
import type { ChartQuery } from "@/lib/query/chart";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDown, ArrowUp, BookOpenText, ExternalLink, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useWorkspace } from "@/lib/store/workspace";
import { useChart } from "@/lib/client/use-chart";
import { storyDrift, storySnapshot, type StoryPoint, type Worksheet } from "@/lib/model/schema";
import { ChartCanvas } from "./sheet/chart-canvas";
import { CHART_ICON } from "./sheet/chart-icons";
import { methodLine, describeFilter } from "@/lib/query/chart";
import { ChartNumbersDialog } from "./sheet/chart-numbers";

export function StoryView() {
  const project = useWorkspace((s) => s.project)!;
  const update = useWorkspace((s) => s.update);
  const addStoryPoint = useWorkspace((s) => s.addStoryPoint);
  const move = (i: number, d: -1 | 1) =>
    update((p) => {
      const j = i + d;
      if (j < 0 || j >= p.story.length) return;
      [p.story[i], p.story[j]] = [p.story[j]!, p.story[i]!];
    });
  const remove = (id: string) => update((p) => void (p.story = p.story.filter((s) => s.id !== id)));

  const AddMenu = ({ label }: { label: string }) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="primary" size="sm" disabled={!project.worksheets.length}>
          <Plus /> {label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {project.worksheets.map((w) => {
          const I = CHART_ICON[w.chart];
          return (
            <DropdownMenuItem key={w.id} onSelect={() => void captureStoryResult(addStoryPoint({ worksheetId: w.id }))}>
              <I /> {w.name}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[920px] px-8 py-10">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Story outline</p>
            <h1 className="mt-2 text-display-lg">Put your charts in order.</h1>
            <p className="mt-1 max-w-xl text-body-sm text-body">Each point pairs a chart with what you want to say about it. Write it in your own words, then export the charts for your slides or report.</p>
          </div>
          {project.story.length > 0 && <AddMenu label="Add point" />}
        </div>

        {project.story.length === 0 ? (
          <div className="mt-10 rounded-lg bg-canvas px-6 py-14 text-center shadow-2">
            <BookOpenText className="mx-auto size-6 text-body" />
            <h2 className="mt-4 text-display-sm">No points yet.</h2>
            <p className="mx-auto mt-1 max-w-sm text-body-sm text-body">{project.worksheets.length ? "Add a chart as your first point, or use “Add to story” from any sheet." : "Build a chart in a sheet first, then add it here."}</p>
            <div className="mt-6 flex justify-center">
              <AddMenu label="Add a chart" />
            </div>
          </div>
        ) : (
          <ol className="mt-8 grid gap-4">
            <AnimatePresence initial={false}>
              {project.story.map((pt, i) => {
                const w = project.worksheets.find((x) => x.id === pt.worksheetId);
                return (
                  <motion.li key={pt.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98 }} className="rounded-lg bg-canvas shadow-3">
                    <div className="flex items-center gap-3 border-b border-hairline px-4 py-2">
                      <span className="inline-flex size-6 items-center justify-center rounded-full bg-ink font-mono text-caption text-white">{i + 1}</span>
                      <Input aria-label={`Point ${i + 1} title`} value={pt.title} onChange={(e) => update((p) => void (p.story.find((s) => s.id === pt.id)!.title = e.target.value))} className="h-8 flex-1 border-transparent bg-transparent text-body-sm font-medium hover:border-hairline" />
                      <Button variant="ghost" size="icon-sm" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                        <ArrowUp />
                      </Button>
                      <Button variant="ghost" size="icon-sm" aria-label="Move down" disabled={i === project.story.length - 1} onClick={() => move(i, 1)}>
                        <ArrowDown />
                      </Button>
                      <Button variant="ghost" size="icon-sm" aria-label="Remove point" onClick={() => remove(pt.id)}>
                        <Trash2 />
                      </Button>
                    </div>
                    <div className="grid gap-4 p-4 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
                      {w || pt.snapshot ? <PointChart pt={pt} live={w} /> : <p className="grid h-56 place-items-center rounded-md bg-canvas-soft text-body-sm text-body">This sheet was deleted.</p>}
                      <PointText pt={pt} />
                    </div>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ol>
        )}
      </div>
    </div>
  );
}

function PointChart({ pt, live }: { pt: StoryPoint; live: Worksheet | undefined }) {
  // A point pins the chart as it was when saved (PRD §7.7): the worksheet and the preparation it
  // was drawn from. It renders that state, whatever the sheet looks like now.
  const project = useWorkspace((s) => s.project)!;
  const updateStoryPoint = useWorkspace((s) => s.updateStoryPoint);
  const snap = pt.snapshot;
  const pinned = useMemo(() => (snap ? { ...project, datasets: snap.datasets } : null), [project, snap]);
  // Points saved before snapshots existed fall back to the live sheet plus any saved filters.
  const legacy = useMemo(() => (live && !snap && pt.filters.length ? { ...live, filters: pt.filters } : live), [live, snap, pt.filters]);
  const w = snap?.worksheet ?? legacy!;
  // A saved result is shown as saved; only points still capturing (or saved before results were
  // kept) compute from their pinned definitions.
  const saved = snap?.result;
  const computed = useChart(saved ? undefined : w, undefined, pinned);
  const chart = useMemo<ChartState>(
    () => (saved ? { query: saved.query as unknown as ChartQuery, values: saved.values, incomplete: null, error: null, loading: false, truncated: saved.truncated, ms: null } : computed),
    [saved, computed],
  );
  const drift = snap ? storyDrift(project, snap) : null;
  const filters = w.filters;
  const [numbers, setNumbers] = useState(false);
  const setView = useWorkspace((s) => s.setView);
  return (
    <div className="flex flex-col rounded-md shadow-hairline">
      <div className="grid gap-1 px-3 pt-2">
        {/* Title and method wrap in full: the aggregation and blanks left out are part of what the chart says. */}
        <div className="min-w-0">
          <p className="text-caption font-medium">{chart.query?.labels.title ?? w.name}</p>
          {methodLine(chart.query?.labels, chart.values) && <p className="font-mono text-caption text-body">{methodLine(chart.query?.labels, chart.values)}</p>}
          {filters.length > 0 && <p className="text-caption text-body">Filter{filters.length === 1 ? "" : "s"}: {filters.map(describeFilter).join("; ")}</p>}
          {drift && (drift.sheet || drift.data) && (
            <div className="mt-1 rounded-sm bg-warning-soft/40 px-2 py-1.5 text-caption text-ink">
              {drift.data
                ? `The data behind this chart has changed since you saved this point (a file was relinked with different contents). ${saved ? "This point still shows the numbers as saved." : "The numbers below use the current data."}`
                : `The sheet has changed since you saved this point on ${new Date(snap!.at).toLocaleDateString()}. This point still shows the saved version.`}{" "}
              {live && (
                <button type="button" className="font-medium underline underline-offset-2" onClick={() => (updateStoryPoint(pt.id, (sp) => void (sp.snapshot = storySnapshot(project, live.id))), void captureStoryResult(pt.id))}>
                  Use the sheet as it is now
                </button>
              )}
            </div>
          )}
          {chart.truncated && <p className="text-caption text-warning-deep">Shows the first 5,000 marks, as on the sheet. Filter the sheet to show all of them.</p>}
        </div>
        <span className="flex items-center gap-3">
          {chart.query && chart.values && chart.values.length > 0 && (
            <Button variant="link" size="sm" className="h-6 px-0 text-caption max-sm:h-11 pointer-coarse:h-11" onClick={() => setNumbers(true)}>
              Numbers
            </Button>
          )}
          {live && <Button variant="link" size="sm" className="h-6 px-0 text-caption max-sm:h-11 pointer-coarse:h-11" onClick={() => setView({ kind: "sheet", worksheetId: live.id })}>
            Open sheet <ExternalLink className="size-3" />
          </Button>}
        </span>
        {numbers && chart.query && chart.values && <ChartNumbersDialog labels={chart.query.labels} values={chart.values} onClose={() => setNumbers(false)} />}
      </div>
      {chart.incomplete ? <p className="grid h-56 place-items-center text-caption text-body">{chart.incomplete}</p> : <ChartCanvas w={w} chart={chart} className="h-56" />}
    </div>
  );
}

function PointText({ pt }: { pt: StoryPoint }) {
  const update = useWorkspace((s) => s.update);
  const set = (k: "text" | "sourceNote" | "caveats", v: string) => update((p) => void (p.story.find((s) => s.id === pt.id)![k] = v));
  const area = "w-full resize-y rounded-sm bg-canvas-soft p-2 text-body-sm shadow-[inset_0_0_0_1px_var(--color-hairline)] outline-none focus:bg-canvas focus:shadow-[inset_0_0_0_1px_var(--color-ink)]";
  return (
    <div className="grid content-start gap-3">
      <div className="grid gap-1">
        <Label htmlFor={`t-${pt.id}`}>What this point says</Label>
        <p id={`th-${pt.id}`} className="text-caption text-body">In your words: what should the reader notice?</p>
        <textarea id={`t-${pt.id}`} aria-describedby={`th-${pt.id}`} rows={4} value={pt.text} onChange={(e) => set("text", e.target.value)} className={area} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`c-${pt.id}`}>Caveats</Label>
        <p id={`ch-${pt.id}`} className="text-caption text-body">Limits, missing data, small groups.</p>
        <textarea id={`c-${pt.id}`} aria-describedby={`ch-${pt.id}`} rows={2} value={pt.caveats} onChange={(e) => set("caveats", e.target.value)} className={area} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`s-${pt.id}`}>Source</Label>
        <p id={`sh-${pt.id}`} className="text-caption text-body">Where the data came from.</p>
        <input id={`s-${pt.id}`} aria-describedby={`sh-${pt.id}`} value={pt.sourceNote} onChange={(e) => set("sourceNote", e.target.value)} className={`${area} h-9 resize-none`} />
      </div>
    </div>
  );
}
