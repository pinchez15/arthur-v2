"use client";
import { useMemo } from "react";
import { compileChart, MAX_MARKS, type ChartQuery } from "@/lib/query/chart";
import { rowsToObjects } from "@/lib/engine/result";
import type { Project, Worksheet, WorksheetFilter } from "@/lib/model/schema";
import { useWorkspace } from "@/lib/store/workspace";
import { useDataset } from "./use-dataset";
import { useSql } from "./use-query";

export interface ChartState {
  query: ChartQuery | null;
  values: Record<string, unknown>[] | null;
  /** Shelves not filled in yet, or a field that no longer exists. */
  incomplete: string | null;
  error: string | null;
  loading: boolean;
  truncated: boolean;
  ms: number | null;
}

export function useChart(w: Worksheet | undefined, extraFilters?: WorksheetFilter[], pinned?: Project | null): ChartState {
  const live = useWorkspace((s) => s.project);
  const project = pinned ?? live;
  const ds = useDataset(w?.datasetId ?? "", undefined, pinned);
  const calcFields = project?.datasets.find((d) => d.id === w?.datasetId)?.calcFields ?? [];
  const compiled = useMemo(() => {
    if (!w || !ds.data) return { q: null, err: null };
    try {
      return { q: compileChart({ worksheet: w, datasetSql: ds.data.sql, columns: ds.data.columns, calcFields, extraFilters }), err: null };
    } catch (e) {
      return { q: null, err: e instanceof Error ? e.message : String(e) };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(w && { ...w, name: undefined, notes: undefined, updatedAt: undefined }), ds.data, JSON.stringify(calcFields), JSON.stringify(extraFilters)]);
  const res = useSql(compiled.q?.sql ?? null);
  const values = useMemo(() => (res.data ? rowsToObjects(res.data).slice(0, MAX_MARKS) : null), [res.data]);
  return {
    query: compiled.q,
    values,
    incomplete: compiled.err,
    error: ds.error ?? res.error,
    loading: ds.loading || res.loading,
    truncated: (res.data?.rows.length ?? 0) > MAX_MARKS,
    ms: res.ms,
  };
}
