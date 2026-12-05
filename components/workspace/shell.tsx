"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { BarChart3, BookOpenText, Check, ChevronLeft, CloudOff, Combine, Database, ImageDown, Loader2, Plus, TriangleAlert, LayoutGrid } from "lucide-react";
import { Mark } from "@/components/brand/wordmark";
import { ModeBadge } from "@/components/projects/mode-badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useWorkspace, type View } from "@/lib/store/workspace";
import { cn } from "@/lib/utils";
import { HomeView } from "./home-view";
import { AddDataView } from "./add-data-view";
import { DataView } from "./data/data-view";
import dynamic from "next/dynamic";
import { CombineView } from "./combine-view";
import { AssignmentRail } from "./assignment-rail";
import { CHART_ICON } from "./sheet/chart-icons";

// Chart views pull in Vega (about 1 MB). Split them out so the workspace opens fast, then warm them when idle.
const loadSheet = () => import("./sheet/sheet-view");
const loadStory = () => import("./story-view");
const loadExport = () => import("./export-view");
const ViewLoading = () => (
  <div className="grid h-full place-items-center text-body-sm text-body" role="status">
    <Loader2 className="size-4 animate-spin" aria-label="Loading" />
  </div>
);
const SheetView = dynamic(() => loadSheet().then((m) => m.SheetView), { ssr: false, loading: ViewLoading });
const StoryView = dynamic(() => loadStory().then((m) => m.StoryView), { ssr: false, loading: ViewLoading });
const ExportView = dynamic(() => loadExport().then((m) => m.ExportView), { ssr: false, loading: ViewLoading });
function warmChartViews() {
  const go = () => void Promise.all([loadSheet(), loadStory(), loadExport()]).catch(() => undefined);
  if ("requestIdleCallback" in window) requestIdleCallback(go, { timeout: 8000 });
  else setTimeout(go, 3000);
}

function SaveIndicator() {
  const save = useWorkspace((s) => s.save);
  const mode = useWorkspace((s) => s.project?.mode);
  const [online, setOnline] = useState(true);
  useEffect(() => {
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    addEventListener("online", on);
    addEventListener("offline", off);
    return () => {
      removeEventListener("online", on);
      removeEventListener("offline", off);
    };
  }, []);
  const where = mode === "server" ? "to your account" : "on this device";
  return (
    <div className="flex items-center gap-3 text-caption text-body" aria-live="polite">
      {!online && (
        <span className="inline-flex items-center gap-1.5 text-warning-deep">
          <CloudOff className="size-3.5" /> {mode === "server" ? "Offline: changes can't be saved" : "Offline: still working locally"}
        </span>
      )}
      {save.status === "saving" && (
        <span className="inline-flex items-center gap-1.5">
          <Loader2 className="size-3.5 animate-spin" /> Saving…
        </span>
      )}
      {save.status === "saved" && (
        <span className="inline-flex items-center gap-1.5">
          <Check className="size-3.5" /> Saved {where}
        </span>
      )}
      {(save.status === "error" || save.status === "conflict") && (
        <span className="inline-flex items-center gap-1.5 text-error-deep" title={save.error}>
          <TriangleAlert className="size-3.5" /> {save.status === "conflict" ? "Changed elsewhere. Reload to continue." : "Not saved. Retrying on next change."}
        </span>
      )}
    </div>
  );
}

function NavItem({ active, onClick, icon: Icon, children, meta }: { active: boolean; onClick: () => void; icon: React.ComponentType<{ className?: string }>; children: React.ReactNode; meta?: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        // Names wrap instead of truncating, so a long sheet or dataset name is always readable.
        "group relative flex min-h-8 w-full items-start gap-2 rounded-sm px-2 py-1.5 text-left text-body-sm leading-5 transition-colors duration-100 max-sm:min-h-11 pointer-coarse:min-h-11 pointer-coarse:items-center",
        active ? "bg-canvas text-ink shadow-2" : "text-body hover:bg-canvas-soft-2 hover:text-ink",
      )}
    >
      <Icon className="mt-[3px] size-3.5 shrink-0 pointer-coarse:mt-0" />
      <span className="min-w-0 flex-1 break-words">{children}</span>
      {meta && <span className="mt-px font-mono text-caption text-body">{meta}</span>}
    </button>
  );
}

function SectionLabel({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-1 mt-5 flex h-6 items-center justify-between px-2 first:mt-0">
      <span className="font-mono text-caption uppercase tracking-wide text-body">{children}</span>
      {action}
    </div>
  );
}

const same = (a: View, b: View) => JSON.stringify(a) === JSON.stringify(b);

export function Shell() {
  const project = useWorkspace((s) => s.project)!;
  const view = useWorkspace((s) => s.view);
  const setView = useWorkspace((s) => s.setView);
  const update = useWorkspace((s) => s.update);
  const addWorksheet = useWorkspace((s) => s.addWorksheet);
  const engine = useWorkspace((s) => s.engine);
  const [name, setName] = useState(project.name);
  useEffect(() => setName(project.name), [project.name]);
  useEffect(warmChartViews, []);

  const datasets = project.datasets;
  const go = (v: View) => setView(v);
  const newSheet = () => {
    const ds = datasets[0];
    if (ds) addWorksheet({ datasetId: ds.id });
    else go({ kind: "add-data" });
  };

  return (
    <div className="flex h-dvh flex-col bg-canvas-soft">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-hairline bg-canvas px-3">
        <Tooltip>
          <TooltipTrigger asChild>
            <Link href="/projects" className="inline-flex h-8 items-center gap-1 rounded-sm px-1.5 text-ink hover:bg-canvas-soft-2" aria-label="All projects">
              <ChevronLeft className="size-3.5 text-body" />
              <Mark className="size-4" />
            </Link>
          </TooltipTrigger>
          <TooltipContent>All projects</TooltipContent>
        </Tooltip>
        <input
          aria-label="Project name"
          value={name}
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name !== project.name && update((p) => void (p.name = name.trim()))}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          className="h-8 min-w-0 max-w-[320px] flex-1 rounded-sm bg-transparent px-2 text-body-sm font-medium text-ink outline-none hover:bg-canvas-soft-2 focus:bg-canvas focus:shadow-[0_0_0_1px_var(--color-hairline-strong)]"
        />
        <ModeBadge mode={project.mode} />
        {project.mode === "local" && engine && !engine.persistent && (
          <span className="inline-flex items-center gap-1 text-caption text-warning-deep" title="This browser didn't allow storage, so data is kept only until you close the tab.">
            <TriangleAlert className="size-3.5" /> Not stored
          </span>
        )}
        <div className="ml-auto flex items-center gap-3">
          <SaveIndicator />
          <Button variant="secondary" size="sm" onClick={() => go({ kind: "export" })}>
            <ImageDown /> Export
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <nav aria-label="Project" className="flex w-60 shrink-0 flex-col overflow-y-auto border-r border-hairline bg-canvas-soft px-2 py-3">
          <NavItem icon={LayoutGrid} active={view.kind === "home"} onClick={() => go({ kind: "home" })}>
            Overview
          </NavItem>
          <SectionLabel
            action={
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="Add data" onClick={() => go({ kind: "add-data" })}>
                    <Plus />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Add data</TooltipContent>
              </Tooltip>
            }
          >
            Data
          </SectionLabel>
          {datasets.length === 0 && (
            <NavItem icon={Plus} active={view.kind === "add-data"} onClick={() => go({ kind: "add-data" })}>
              Add data
            </NavItem>
          )}
          {datasets.map((d) => {
            const src = d.base.kind === "source" ? project.sources.find((s) => s.id === (d.base as { sourceId: string }).sourceId) : undefined;
            return (
              <NavItem
                key={d.id}
                icon={d.base.kind === "source" ? Database : Combine}
                active={view.kind === "data" && view.datasetId === d.id}
                onClick={() => go({ kind: "data", datasetId: d.id, tab: "profile" })}
                meta={src?.status === "missing" ? <TriangleAlert className="size-3.5 text-warning-deep" aria-label="Missing" /> : d.cursor > 0 ? `${d.cursor} step${d.cursor === 1 ? "" : "s"}` : undefined}
              >
                {d.name}
              </NavItem>
            );
          })}
          {datasets.length >= 1 && (
            <NavItem icon={Combine} active={view.kind === "combine"} onClick={() => go({ kind: "combine" })}>
              Join or stack
            </NavItem>
          )}

          <SectionLabel
            action={
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="New sheet" onClick={newSheet}>
                    <Plus />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>New sheet</TooltipContent>
              </Tooltip>
            }
          >
            Sheets
          </SectionLabel>
          {project.worksheets.length === 0 && <p className="px-2 py-1 text-caption text-body">No charts yet.</p>}
          {project.worksheets.map((w) => (
            <NavItem key={w.id} icon={CHART_ICON[w.chart] ?? BarChart3} active={view.kind === "sheet" && view.worksheetId === w.id} onClick={() => go({ kind: "sheet", worksheetId: w.id })}>
              {w.name}
            </NavItem>
          ))}

          <SectionLabel>Present</SectionLabel>
          <NavItem icon={BookOpenText} active={view.kind === "story"} onClick={() => go({ kind: "story" })} meta={project.story.length || undefined}>
            Story outline
          </NavItem>
          <NavItem icon={ImageDown} active={view.kind === "export"} onClick={() => go({ kind: "export" })}>
            Export
          </NavItem>

          {project.assignment.enabled && (
            <div className="mt-auto pt-6">
              <AssignmentRail />
            </div>
          )}
        </nav>

        <main className="min-w-0 flex-1 overflow-hidden">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={view.kind + ("datasetId" in view ? view.datasetId : "") + ("worksheetId" in view ? view.worksheetId : "")}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
              className="h-full"
            >
              {view.kind === "home" && <HomeView />}
              {view.kind === "add-data" && <AddDataView />}
              {view.kind === "data" && <DataView datasetId={view.datasetId} tab={view.tab ?? "profile"} />}
              {view.kind === "combine" && <CombineView />}
              {view.kind === "sheet" && <SheetView worksheetId={view.worksheetId} />}
              {view.kind === "story" && <StoryView />}
              {view.kind === "export" && <ExportView />}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
export { same as sameView };
