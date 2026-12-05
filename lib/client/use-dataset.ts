"use client";
import { compileDataset, type CompiledDataset } from "@/lib/query/pipeline";
import type { Project } from "@/lib/model/schema";
import { useWorkspace } from "@/lib/store/workspace";
import { useAsync, type QueryState } from "./use-query";

/** The compiled SQL + columns of a dataset (optionally only up to step `upTo`). */
/** `pinned` compiles against a saved project state (a story point's snapshot) instead of the live one. */
export function useDataset(datasetId: string, upTo?: number, pinned?: Project | null): QueryState<CompiledDataset> & { key: string } {
  const live = useWorkspace((s) => s.project);
  const project = pinned ?? live;
  const engine = useWorkspace((s) => s.engine);
  const version = useWorkspace((s) => s.dataVersion);
  const ds = project?.datasets.find((d) => d.id === datasetId);
  // Recompile only when something the SQL depends on changes.
  const key = JSON.stringify([version, datasetId, upTo, project?.datasets.map((d) => [d.id, d.base, d.steps, d.cursor]), project?.sources.map((s) => [s.id, s.status, s.columns, s.version])]);
  const state = useAsync(project && engine && ds ? () => compileDataset(project, datasetId, { upTo, describe: engine.describe }) : null, [key, !!engine]);
  return { ...state, key };
}
