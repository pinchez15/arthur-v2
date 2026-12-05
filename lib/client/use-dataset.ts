"use client";
import { compileDataset, type CompiledDataset } from "@/lib/query/pipeline";
import { useWorkspace } from "@/lib/store/workspace";
import { useAsync, type QueryState } from "./use-query";

/** The compiled SQL + columns of a dataset (optionally only up to step `upTo`). */
export function useDataset(datasetId: string, upTo?: number): QueryState<CompiledDataset> & { key: string } {
  const project = useWorkspace((s) => s.project);
  const engine = useWorkspace((s) => s.engine);
  const version = useWorkspace((s) => s.dataVersion);
  const ds = project?.datasets.find((d) => d.id === datasetId);
  // Recompile only when something the SQL depends on changes.
  const key = JSON.stringify([version, datasetId, upTo, project?.datasets.map((d) => [d.id, d.base, d.steps, d.cursor]), project?.sources.map((s) => [s.id, s.status, s.columns, s.version])]);
  const state = useAsync(project && engine && ds ? () => compileDataset(project, datasetId, { upTo, describe: engine.describe }) : null, [key, !!engine]);
  return { ...state, key };
}
