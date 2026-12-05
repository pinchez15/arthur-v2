"use client";
import { AlertTriangle, BarChart3, Code2, ListChecks, Rows3, ScanSearch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useWorkspace } from "@/lib/store/workspace";
import { useDataset } from "@/lib/client/use-dataset";
import { formatBytes, formatCount } from "@/lib/utils";
import { ProfileTab } from "./profile-tab";
import { GridTab } from "./grid-tab";
import { PrepareTab } from "./prepare-tab";
import { SqlTab } from "./sql-tab";
import { LocalImport } from "../add-data-view";
import { useState } from "react";

type Tab = "profile" | "grid" | "prepare" | "sql";

export function DataView({ datasetId, tab }: { datasetId: string; tab: Tab }) {
  const project = useWorkspace((s) => s.project)!;
  const setView = useWorkspace((s) => s.setView);
  const addWorksheet = useWorkspace((s) => s.addWorksheet);
  const ds = project.datasets.find((d) => d.id === datasetId);
  const compiled = useDataset(datasetId);
  const [relinking, setRelinking] = useState(false);
  if (!ds) return null;
  const src = ds.base.kind === "source" ? project.sources.find((s) => s.id === (ds.base as { sourceId: string }).sourceId) : undefined;

  if (src?.status === "missing") {
    if (relinking) return <LocalImport relinkSourceId={src.id} />;
    return (
      <div className="grid h-full place-items-center p-8">
        <div className="max-w-md rounded-lg bg-canvas p-8 shadow-4">
          <AlertTriangle className="size-5 text-warning-deep" />
          <h1 className="mt-4 text-display-sm">{src.fileName} needs to be found again.</h1>
          <p className="mt-2 text-body-sm text-body">
            {src.stored ? "Its copy in this browser was cleared (for example by clearing site data)." : "You chose not to keep a copy in this browser."} Your {ds.cursor} cleaning step{ds.cursor === 1 ? "" : "s"} and every chart are safe and will reconnect.
          </p>
          <p className="mt-3 font-mono text-caption text-body">
            Expected: {src.fileName} · {formatBytes(src.size)} · {formatCount(src.rowCount)} rows
          </p>
          <Button variant="primary" className="mt-6" onClick={() => setRelinking(true)}>
            Find the file
          </Button>
        </div>
      </div>
    );
  }

  const go = (t: Tab) => setView({ kind: "data", datasetId, tab: t });
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-end justify-between gap-4 border-b border-hairline bg-canvas px-6 pt-4">
        <div className="min-w-0 pb-3">
          <h1 className="truncate text-display-sm">{ds.name}</h1>
          <p className="font-mono text-caption text-body">
            {src ? `${src.fileName} · ` : ""}
            {compiled.data ? `${compiled.data.columns.length} columns` : "…"}
            {ds.cursor > 0 ? ` · ${ds.cursor} prep step${ds.cursor === 1 ? "" : "s"} applied · original file unchanged` : " · original, unchanged"}
          </p>
        </div>
        <div className="flex items-center gap-2 pb-2">
          <Tabs value={tab} onValueChange={(v) => go(v as Tab)}>
            <TabsList>
              <TabsTrigger value="profile">
                <ScanSearch /> Profile
              </TabsTrigger>
              <TabsTrigger value="grid">
                <Rows3 /> Rows
              </TabsTrigger>
              <TabsTrigger value="prepare">
                <ListChecks /> Prepare{ds.cursor > 0 && <span className="ml-1 font-mono text-caption text-body">{ds.cursor}</span>}
              </TabsTrigger>
              <TabsTrigger value="sql">
                <Code2 /> SQL
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <Button variant={tab === "profile" ? "primary" : "secondary"} size="sm" onClick={() => addWorksheet({ datasetId })}>
            <BarChart3 /> Chart this
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        {compiled.error ? (
          <div className="m-6 rounded-md bg-error-soft/50 p-4 text-body-sm text-error-deep shadow-hairline" role="alert">
            <p className="font-medium">This dataset can&rsquo;t be computed.</p>
            <p className="mt-1">{compiled.error}</p>
            {ds.cursor > 0 && (
              <Button variant="secondary" size="sm" className="mt-3" onClick={() => go("prepare")}>
                Review prep steps
              </Button>
            )}
          </div>
        ) : tab === "profile" ? (
          <ProfileTab datasetId={datasetId} compiled={compiled.data} />
        ) : tab === "grid" ? (
          <GridTab compiled={compiled.data} />
        ) : tab === "prepare" ? (
          <PrepareTab datasetId={datasetId} />
        ) : (
          <SqlTab datasetId={datasetId} compiled={compiled.data} />
        )}
      </div>
    </div>
  );
}
