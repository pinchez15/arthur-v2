"use client";
// Local projects live in IndexedDB (manifest) + OPFS (DuckDB data). Never uploaded. PRD §7.1.
import { createStore, del, get, set } from "idb-keyval";
import { MANIFEST_VERSION, Project } from "@/lib/model/schema";

export interface ProjectSummary {
  id: string;
  name: string;
  mode: "local" | "server";
  updatedAt: number;
  createdAt: number;
  sources: number;
  worksheets: number;
  assignment: boolean;
}

const store = () => createStore("arthur", "projects");
const INDEX = "index";

export function summarize(p: Project): ProjectSummary {
  return {
    id: p.id,
    name: p.name,
    mode: p.mode,
    updatedAt: p.updatedAt,
    createdAt: p.createdAt,
    sources: p.sources.length,
    worksheets: p.worksheets.length,
    assignment: p.assignment.enabled,
  };
}

export async function listLocal(): Promise<ProjectSummary[]> {
  const idx = ((await get(INDEX, store())) as ProjectSummary[] | undefined) ?? [];
  return [...idx].sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadLocal(id: string): Promise<Project | null> {
  const raw = await get(`p:${id}`, store());
  if (!raw) return null;
  const parsed = Project.safeParse(migrate(raw));
  if (!parsed.success) throw new Error(`This project could not be opened: ${parsed.error.issues[0]?.message ?? "invalid data"}`);
  return parsed.data;
}

/** Writes the manifest, then the index. A failure leaves the previous manifest intact. */
export async function saveLocal(p: Project): Promise<void> {
  const valid = Project.parse(p);
  await set(`p:${p.id}`, valid, store());
  const idx = ((await get(INDEX, store())) as ProjectSummary[] | undefined) ?? [];
  const next = [summarize(valid), ...idx.filter((x) => x.id !== p.id)];
  await set(INDEX, next, store());
}

export async function deleteLocal(id: string): Promise<void> {
  await del(`p:${id}`, store());
  const idx = ((await get(INDEX, store())) as ProjectSummary[] | undefined) ?? [];
  await set(
    INDEX,
    idx.filter((x) => x.id !== id),
    store(),
  );
  try {
    const root = await navigator.storage.getDirectory();
    for (const suffix of [".duckdb", ".duckdb.wal"]) await root.removeEntry(`${dbNameFor(id)}${suffix}`).catch(() => {});
  } catch {}
}

export const dbNameFor = (projectId: string) => `arthur_${projectId}`;

export async function storageEstimate(): Promise<{ usage: number; quota: number; persisted: boolean } | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) return null;
  const e = await navigator.storage.estimate();
  const persisted = (await navigator.storage.persisted?.()) ?? false;
  return { usage: e.usage ?? 0, quota: e.quota ?? 0, persisted };
}

export async function requestPersistence(): Promise<boolean> {
  return (await navigator.storage?.persist?.()) ?? false;
}

function migrate(raw: unknown): unknown {
  const r = raw as { manifestVersion?: number };
  if (r.manifestVersion === MANIFEST_VERSION) return raw;
  return raw; // v1 is the first version; future migrations go here.
}
