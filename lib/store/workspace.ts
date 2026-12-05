"use client";
// Workspace state for one open project. Every change goes through `update`, which stamps
// updatedAt and schedules a save (local: IndexedDB; server: API with optimistic concurrency).
import { create } from "zustand";
import type { AuditEntry, Dataset, Project, Step, StoryPoint, Worksheet } from "@/lib/model/schema";
import { newId, storySnapshot } from "@/lib/model/schema";
import { describeStep } from "@/lib/query/pipeline";
import type { Engine } from "@/lib/engine/engine";

export type View =
  | { kind: "home" }
  | { kind: "data"; datasetId: string; tab?: "profile" | "grid" | "prepare" | "sql" }
  | { kind: "add-data" }
  | { kind: "combine" }
  | { kind: "sheet"; worksheetId: string }
  | { kind: "story"; pointId?: string }
  | { kind: "export" };

export type SaveState = { status: "idle" | "saving" | "saved" | "error" | "conflict"; at?: number; error?: string };

interface WorkspaceState {
  project: Project | null;
  engine: Engine | null;
  engineError: string | null;
  view: View;
  save: SaveState;
  /** Bumped when underlying data changes so cached query results are discarded. */
  dataVersion: number;
  setProject(p: Project | null): void;
  setEngine(e: Engine | null, error?: string | null): void;
  setView(v: View): void;
  setSave(s: SaveState): void;
  update(fn: (draft: Project) => void, opts?: { audit?: Omit<AuditEntry, "at"> }): void;
  bumpData(): void;
  // preparation
  applyStep(datasetId: string, step: Step extends infer S ? (S extends unknown ? Omit<S, "id" | "at"> : never) : never, rows?: { before: number | null; after: number | null; changed?: number | null }): void;
  undo(datasetId: string): void;
  redo(datasetId: string): void;
  removeStep(datasetId: string, stepId: string): void;
  // worksheets
  addWorksheet(w: Partial<Worksheet> & { datasetId: string }): string;
  updateWorksheet(id: string, fn: (w: Worksheet) => void): void;
  duplicateWorksheet(id: string): string;
  deleteWorksheet(id: string): void;
  // story
  addStoryPoint(p: Partial<StoryPoint> & { worksheetId: string }): string;
  updateStoryPoint(id: string, fn: (p: StoryPoint) => void): void;
}

let saveHandler: ((p: Project) => Promise<void>) | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
export function setSaveHandler(fn: ((p: Project) => Promise<void>) | null) {
  saveHandler = fn;
}

function scheduleSave(get: () => WorkspaceState, set: (s: Partial<WorkspaceState>) => void) {
  if (saveTimer) clearTimeout(saveTimer);
  set({ save: { status: "saving" } });
  saveTimer = setTimeout(async () => {
    const p = get().project;
    if (!p || !saveHandler) return;
    try {
      await saveHandler(p);
      set({ save: { status: "saved", at: Date.now() } });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      set({ save: { status: /conflict/i.test(msg) ? "conflict" : "error", error: msg } });
    }
  }, 400);
}

/** Save the project now and wait for it, e.g. before dropping data the old manifest still names. */
export async function saveNow(): Promise<void> {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  const p = useWorkspace.getState().project;
  if (!p || !saveHandler) return;
  await saveHandler(p);
  useWorkspace.setState({ save: { status: "saved", at: Date.now() } });
}

export const useWorkspace = create<WorkspaceState>((set, get) => ({
  project: null,
  engine: null,
  engineError: null,
  view: { kind: "home" },
  save: { status: "idle" },
  dataVersion: 0,
  setProject: (p) => set({ project: p, view: { kind: "home" }, save: { status: p ? "saved" : "idle", at: p?.updatedAt } }),
  setEngine: (engine, error = null) => set({ engine, engineError: error }),
  setView: (view) => set({ view }),
  setSave: (save) => set({ save }),
  bumpData: () => set({ dataVersion: get().dataVersion + 1 }),
  update(fn, opts) {
    const cur = get().project;
    if (!cur) return;
    const next = structuredClone(cur);
    fn(next);
    next.updatedAt = Date.now();
    if (opts?.audit) next.audit = [...next.audit, { ...opts.audit, at: next.updatedAt }].slice(-500);
    set({ project: next });
    scheduleSave(get, set);
  },
  applyStep(datasetId, partial, rows) {
    const step = { ...partial, id: newId("step"), at: Date.now() } as Step;
    get().update(
      (p) => {
        const ds = p.datasets.find((d) => d.id === datasetId);
        if (!ds) return;
        ds.steps = [...ds.steps.slice(0, ds.cursor), step];
        ds.cursor = ds.steps.length;
      },
      { audit: { datasetId, stepId: step.id, action: "apply", op: step.op, summary: describeStep(step), rowsBefore: rows?.before ?? null, rowsAfter: rows?.after ?? null, valuesChanged: rows?.changed ?? null, reversible: true } },
    );
  },
  undo(datasetId) {
    const ds = get().project?.datasets.find((d) => d.id === datasetId);
    if (!ds || ds.cursor === 0) return;
    const step = ds.steps[ds.cursor - 1]!;
    get().update(
      (p) => {
        const d = p.datasets.find((x) => x.id === datasetId)!;
        d.cursor -= 1;
      },
      { audit: { datasetId, stepId: step.id, action: "undo", op: step.op, summary: `Undo: ${describeStep(step)}`, rowsBefore: null, rowsAfter: null, reversible: true } },
    );
  },
  redo(datasetId) {
    const ds = get().project?.datasets.find((d) => d.id === datasetId);
    if (!ds || ds.cursor >= ds.steps.length) return;
    const step = ds.steps[ds.cursor]!;
    get().update(
      (p) => {
        const d = p.datasets.find((x) => x.id === datasetId)!;
        d.cursor += 1;
      },
      { audit: { datasetId, stepId: step.id, action: "redo", op: step.op, summary: `Redo: ${describeStep(step)}`, rowsBefore: null, rowsAfter: null, reversible: true } },
    );
  },
  removeStep(datasetId, stepId) {
    const ds = get().project?.datasets.find((d) => d.id === datasetId);
    const idx = ds?.steps.findIndex((s) => s.id === stepId) ?? -1;
    if (!ds || idx < 0) return;
    const step = ds.steps[idx]!;
    get().update(
      (p) => {
        const d = p.datasets.find((x) => x.id === datasetId)!;
        d.steps = d.steps.filter((s) => s.id !== stepId);
        if (idx < d.cursor) d.cursor -= 1;
      },
      { audit: { datasetId, stepId, action: "remove", op: step.op, summary: `Removed: ${describeStep(step)}`, rowsBefore: null, rowsAfter: null, reversible: false } },
    );
  },
  addWorksheet(w) {
    const id = newId("ws");
    const now = Date.now();
    get().update((p) => {
      const n = p.worksheets.length + 1;
      p.worksheets.push({
        id,
        name: w.name ?? `Sheet ${n}`,
        datasetId: w.datasetId,
        chart: w.chart ?? "bar",
        x: w.x,
        y: w.y,
        color: w.color,
        detail: w.detail ?? [],
        filters: w.filters ?? [],
        format: w.format ?? { sort: "none", numberFormat: "auto", palette: "categorical", showLabels: false, nulls: "show" },
        group: w.group,
        notes: w.notes,
        createdAt: now,
        updatedAt: now,
      });
    });
    set({ view: { kind: "sheet", worksheetId: id } });
    return id;
  },
  updateWorksheet(id, fn) {
    get().update((p) => {
      const w = p.worksheets.find((x) => x.id === id);
      if (!w) return;
      fn(w);
      w.updatedAt = Date.now();
    });
  },
  duplicateWorksheet(id) {
    const nid = newId("ws");
    get().update((p) => {
      const i = p.worksheets.findIndex((x) => x.id === id);
      if (i < 0) return;
      const src = p.worksheets[i]!;
      p.worksheets.splice(i + 1, 0, { ...structuredClone(src), id: nid, name: `${src.name} (copy)`, createdAt: Date.now(), updatedAt: Date.now() });
    });
    set({ view: { kind: "sheet", worksheetId: nid } });
    return nid;
  },
  deleteWorksheet(id) {
    get().update((p) => {
      p.worksheets = p.worksheets.filter((x) => x.id !== id);
      p.story = p.story.filter((s) => s.worksheetId !== id);
    });
    set({ view: { kind: "home" } });
  },
  addStoryPoint(sp) {
    const id = newId("pt");
    get().update((p) => {
      const ws = p.worksheets.find((w) => w.id === sp.worksheetId);
      p.story.push({ id, worksheetId: sp.worksheetId, filters: [], title: sp.title ?? ws?.name ?? "Untitled point", text: sp.text ?? "", sourceNote: sp.sourceNote ?? "", caveats: sp.caveats ?? "", snapshot: storySnapshot(p, sp.worksheetId) });
    });
    return id;
  },
  updateStoryPoint(id, fn) {
    get().update((p) => {
      const s = p.story.find((x) => x.id === id);
      if (s) fn(s);
    });
  },
}));

export function datasetFor(p: Project, id: string): Dataset | undefined {
  return p.datasets.find((d) => d.id === id);
}
