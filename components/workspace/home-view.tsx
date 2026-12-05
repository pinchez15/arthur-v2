"use client";
import { useRef, useState } from "react";
import { ArrowRight, BarChart3, Database, FileUp, Loader2, Sparkles, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { railSteps } from "@/lib/analysis/assignment";
import { useWorkspace } from "@/lib/store/workspace";
import { formatBytes, formatCount } from "@/lib/utils";
import { SAMPLES, addSampleDataset, type SampleId } from "./samples";
import { CHART_ICON, CHART_LABEL } from "./sheet/chart-icons";
import { toast } from "sonner";
import { handOffFile } from "./add-data-view";

export function HomeView() {
  const project = useWorkspace((s) => s.project)!;
  const setView = useWorkspace((s) => s.setView);
  const addWorksheet = useWorkspace((s) => s.addWorksheet);

  if (project.sources.length === 0) return <FirstRun />;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1040px] px-8 py-10">
        <p className="eyebrow">Overview</p>
        <h1 className="mt-2 text-display-lg">{project.name}</h1>
        <NextStep />
        <div className="mt-8 grid gap-6 lg:grid-cols-[1.3fr_1fr]">
          <section className="rounded-md bg-canvas shadow-2">
            <header className="flex items-center justify-between border-b border-hairline px-5 py-3">
              <h2 className="text-body-sm font-medium">Data</h2>
              <Button variant="ghost" size="sm" onClick={() => setView({ kind: "add-data" })}>
                <FileUp /> Add data
              </Button>
            </header>
            <ul className="divide-y divide-hairline">
              {project.datasets.map((d) => {
                const src = d.base.kind === "source" ? project.sources.find((s) => s.id === (d.base as { sourceId: string }).sourceId) : undefined;
                return (
                  <li key={d.id}>
                    <button onClick={() => setView({ kind: "data", datasetId: d.id, tab: "profile" })} className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-canvas-soft">
                      <Database className="size-4 text-body" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-body-sm font-medium">{d.name}</span>
                        <span className="flex flex-wrap gap-x-2 font-mono text-caption text-body">
                          {(src ? [src.fileName, `${formatCount(src.rowCount)} rows · ${src.columns.length} columns`, formatBytes(src.size)] : [d.base.kind === "join" ? "Joined dataset" : "Stacked dataset"])
                            .concat(d.cursor > 0 ? [`${d.cursor} cleaning step${d.cursor === 1 ? "" : "s"}`] : [])
                            .map((bit, i) => (
                              <span key={i} className="whitespace-nowrap">
                                {i > 0 && <span aria-hidden>· </span>}
                                {bit}
                              </span>
                            ))}
                        </span>
                      </span>
                      {src?.status === "missing" ? (
                        <span className="inline-flex items-center gap-1 text-caption text-warning-deep">
                          <TriangleAlert className="size-3.5" /> Needs relinking
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-caption text-body">
                          Profile <ArrowRight className="size-4" aria-hidden />
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
          <section className="rounded-md bg-canvas shadow-2">
            <header className="flex items-center justify-between border-b border-hairline px-5 py-3">
              <h2 className="text-body-sm font-medium">Sheets</h2>
              <Button variant="ghost" size="sm" onClick={() => addWorksheet({ datasetId: project.datasets[0]!.id })}>
                <BarChart3 /> New sheet
              </Button>
            </header>
            {project.worksheets.length === 0 ? (
              <div className="px-5 py-8 text-center">
                <p className="text-body-sm text-body">Charts you build appear here.</p>
                <Button variant="primary" size="sm" className="mt-4" onClick={() => addWorksheet({ datasetId: project.datasets[0]!.id })}>
                  Build your first chart
                </Button>
              </div>
            ) : (
              <ul className="divide-y divide-hairline">
                {project.worksheets.slice(0, 8).map((w) => {
                  const Icon = CHART_ICON[w.chart];
                  return (
                    <li key={w.id}>
                      <button onClick={() => setView({ kind: "sheet", worksheetId: w.id })} className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-canvas-soft">
                        <Icon className="size-4 text-body" />
                        <span className="min-w-0 flex-1 truncate text-body-sm">{w.name}</span>
                        <span className="font-mono text-caption text-body">{CHART_LABEL[w.chart]}</span>
                        <ArrowRight className="size-4 text-body" aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
        <section className="mt-6 rounded-md bg-canvas shadow-2">
          <header className="border-b border-hairline px-5 py-3">
            <h2 className="text-body-sm font-medium">Recent changes</h2>
          </header>
          {project.audit.length === 0 ? (
            <p className="px-5 py-4 text-body-sm text-body">Nothing yet.</p>
          ) : (
            <ol className="divide-y divide-hairline">
              {[...project.audit]
                .reverse()
                .slice(0, 6)
                .map((a, i) => (
                  <li key={i} className="flex items-center gap-3 px-5 py-2.5 text-body-sm">
                    <span className="w-28 shrink-0 font-mono text-caption text-body">{new Date(a.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                    <span className="min-w-0 flex-1 truncate">{a.summary}</span>
                    {a.rowsAfter != null && <span className="tabular font-mono text-caption text-body">{formatCount(a.rowsAfter)} rows</span>}
                  </li>
                ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}

function FirstRun() {
  const setView = useWorkspace((s) => s.setView);
  const [adding, setAdding] = useState<SampleId | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const add = (id: SampleId) => {
    setAdding(id);
    addSampleDataset(id)
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : String(e)))
      .finally(() => setAdding(null));
  };
  // Choose a file opens the system picker straight away; the import screen opens with that file.
  const picked = (f: File | undefined) => {
    if (!f) return;
    handOffFile(f);
    setView({ kind: "add-data" });
  };
  return (
    <div className="h-full overflow-y-auto">
      <div className="relative overflow-hidden">
        <div aria-hidden className="mesh pointer-events-none absolute inset-x-0 -top-48 h-96 opacity-60" />
        <div className="relative mx-auto max-w-[760px] px-8 pb-10 pt-16 text-center">
          <h1 className="text-display-lg">Add data to begin.</h1>
          <p className="mx-auto mt-2 max-w-md text-body-md text-body">You&rsquo;ll see a preview and choose column types before anything is stored. The original file is never changed.</p>
          <Button variant="primary" size="pill" className="mt-7" onClick={() => input.current?.click()}>
            <FileUp /> Choose a file
          </Button>
          <input ref={input} type="file" className="sr-only" tabIndex={-1} aria-hidden accept=".csv,.tsv,.txt,.tab,.xlsx,.parquet,.pq,.json,.jsonl,.ndjson" onChange={(e) => picked(e.target.files?.[0])} />
          <p className="mt-3 font-mono text-caption text-body">CSV · TSV · Excel · Parquet · JSON</p>
        </div>
      </div>
      <div className="mx-auto max-w-[760px] px-8 pb-16">
        <p className="eyebrow flex items-center gap-1.5">
          <Sparkles className="size-3.5" /> Or practise with a sample
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {(Object.keys(SAMPLES) as SampleId[]).map((id) => {
            const s = SAMPLES[id];
            return (
              <button key={id} type="button" disabled={!!adding} aria-busy={adding === id} onClick={() => add(id)} className="flex flex-col gap-2 rounded-md bg-canvas p-4 text-left shadow-2 transition-shadow hover:shadow-4 disabled:cursor-default disabled:hover:shadow-2">
                <span className="flex items-center gap-2 text-body-sm font-medium">
                  {s.title}
                  {adding === id && <Loader2 className="size-3.5 animate-spin" aria-label="Loading" />}
                </span>
                <span className="text-caption text-body">{s.blurb}</span>
                <span className="mt-auto pt-2 font-mono text-caption text-body">{adding === id ? "Reading the sample…" : s.license}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * For assignment projects: the checklist's next step, with the one action that does it, so the
 * overview and the rail point the same way.
 */
function NextStep() {
  const project = useWorkspace((s) => s.project)!;
  const setView = useWorkspace((s) => s.setView);
  const addWorksheet = useWorkspace((s) => s.addWorksheet);
  if (!project.assignment.enabled) return null;
  const next = railSteps(project).find((s) => !s.done);
  if (!next) return null;
  const ds = project.datasets[0];
  const action: { label: string; run: () => void } | null =
    next.id === "check" && ds
      ? { label: "Open the profile", run: () => setView({ kind: "data", datasetId: ds.id, tab: "profile" }) }
      : next.id === "clean" && ds
        ? { label: "Prepare the data", run: () => setView({ kind: "data", datasetId: ds.id, tab: "prepare" }) }
        : next.id === "chart" && ds
          ? { label: project.worksheets[0] ? "Open your sheet" : "Build a chart", run: () => (project.worksheets[0] ? setView({ kind: "sheet", worksheetId: project.worksheets[0].id }) : addWorksheet({ datasetId: ds.id })) }
          : next.id === "explain"
            ? { label: "Open the story outline", run: () => setView({ kind: "story" }) }
            : next.id === "export"
              ? { label: "Export", run: () => setView({ kind: "export" }) }
              : null;
  return (
    <section aria-labelledby="next-step" className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-md bg-canvas px-5 py-4 shadow-2">
      <div className="min-w-0 flex-1">
        <p className="eyebrow">Next in your checklist</p>
        <h2 id="next-step" className="mt-1 text-body-md font-medium">{next.title}</h2>
        <p className="text-body-sm text-body">{next.hint}</p>
      </div>
      {action && (
        <Button variant="primary" size="md" onClick={action.run}>
          {action.label} <ArrowRight />
        </Button>
      )}
    </section>
  );
}
