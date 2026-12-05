"use client";
// Adds a file to the open project as a new source + dataset (local mode). PRD §7.2.
import type { Column, ImportOptions, Source } from "@/lib/model/schema";
import { newId } from "@/lib/model/schema";
import { saveNow, useWorkspace } from "@/lib/store/workspace";
import { fileKey } from "@/lib/client/upload";

/**
 * The file's identity for relinking. Files up to 256 MiB get a full SHA-256. Larger ones get a
 * sampled key ("k:" + SHA-256 of the first and last MiB, the size and the mtime), so every
 * file has one and a different file is still noticed.
 */
export async function sha256(file: File): Promise<string | undefined> {
  if (!crypto.subtle) return undefined;
  if (file.size > 256 * 1024 * 1024) return `k:${await fileKey(file)}`;
  const h = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function tableNameFor(sourceId: string) {
  return `src_${sourceId.replace(/^src_/, "")}`;
}

/** A relink file whose contents differ from the original's: the student confirms before it's adopted. */
export class ContentChangedError extends Error {
  /** The checked import, kept so confirming doesn't read the file again; drop it if the student backs out. */
  constructor(name: string, readonly staged: Staged) {
    super(`This file has the same columns as ${name}, but different contents.`);
  }
}

export interface Staged {
  table: string;
  columns: Column[];
  rowCount: number;
}

/** Drops a relink import the student decided not to use. */
export async function discardStaged(staged: Staged) {
  await useWorkspace.getState().engine?.dropTable?.(staged.table).catch(() => {});
}

export async function importLocalFile(file: File, options: ImportOptions, opts: { name?: string; stored?: boolean; replaceSourceId?: string; accept?: Staged } = {}): Promise<{ sourceId: string; datasetId: string; contentChanged?: boolean }> {
  const ws = useWorkspace.getState();
  const engine = ws.engine;
  if (!engine?.importFile) throw new Error("The data engine isn't ready yet.");
  const existing = opts.replaceSourceId ? ws.project?.sources.find((s) => s.id === opts.replaceSourceId) : undefined;
  const sourceId = existing?.id ?? newId("src");
  const hash = await sha256(file).catch(() => undefined);
  const contentChanged = !!existing?.sha256 && !!hash && existing.sha256 !== hash;
  if (opts.stored !== false && !opts.accept) await ensureRoom(file.size);
  // A relink goes into a new versioned table. The manifest switches to it only after the schema
  // check passes and the save completes; the old table is dropped last. A crash at any point
  // leaves the saved manifest naming a table that holds its own data (the other one is an orphan,
  // dropped on the next open).
  const table = opts.accept?.table ?? (existing ? `${tableNameFor(sourceId)}_v${existing.version + 1}_${Math.random().toString(36).slice(2, 6)}` : tableNameFor(sourceId));
  let imported: { columns: Column[]; rowCount: number };
  if (opts.accept) imported = opts.accept;
  else
    try {
      imported = await engine.importFile(file, table, options, { temp: opts.stored === false });
    } catch (e) {
      if (!isQuotaError(e)) throw e;
      await engine.dropTable?.(table).catch(() => {});
      throw new Error(OUT_OF_ROOM);
    }
  const { columns, rowCount } = imported;
  if (existing && !opts.accept) {
    // The columns first: a file missing what the steps and charts use is refused outright.
    const problem = relinkProblem(existing.columns, columns);
    if (problem) {
      await engine.dropTable?.(table).catch(() => {});
      throw new Error(problem);
    }
    // Then identity: different contents wait for the student's go-ahead, with the import kept.
    if (contentChanged) throw new ContentChangedError(existing.fileName, { table, columns, rowCount });
  }
  let datasetId = ws.project?.datasets.find((d) => d.base.kind === "source" && d.base.sourceId === sourceId)?.id ?? newId("ds");
  ws.update(
    (p) => {
      const src: Source = {
        id: sourceId,
        name: opts.name ?? file.name.replace(/\.[^.]+$/, ""),
        fileName: file.name,
        size: file.size,
        sha256: hash,
        lastModified: file.lastModified,
        options,
        table,
        columns,
        rowCount,
        stored: opts.stored ?? true,
        status: "ready",
        addedAt: existing?.addedAt ?? Date.now(),
        version: (existing?.version ?? 0) + 1,
      };
      const i = p.sources.findIndex((s) => s.id === sourceId);
      if (i >= 0) {
        // Relink/re-import: same source id, new version. Steps and charts keep pointing at it (PRD §7.1).
        src.name = existing?.name ?? src.name;
        p.sources[i] = src;
      } else p.sources.push(src);
      if (!p.datasets.some((d) => d.id === datasetId)) {
        p.datasets.push({ id: datasetId, name: src.name, base: { kind: "source", sourceId }, steps: [], cursor: 0, calcFields: [] });
      }
      if (p.assignment.enabled) p.assignment.done.add = true;
    },
    { audit: { datasetId, action: existing ? "relink" : "import", op: "import", summary: `${existing ? "Re-imported" : "Imported"} ${file.name} (${rowCount.toLocaleString()} rows, ${columns.length} columns)`, rowsBefore: null, rowsAfter: rowCount, reversible: false } },
  );
  if (existing) {
    // The saved manifest must name the new table before the old one goes.
    await saveNow();
    if (existing.table !== table) await engine.dropTable?.(existing.table).catch(() => {});
  }
  ws.bumpData();
  return { sourceId, datasetId, contentChanged };
}

export const COMMON_NULLS = ["NA", "N/A", "n/a", "null", "NULL", "None", "-", "."];

/** Find text values in a preview that look like "missing" markers. */
export function detectNullMarkers(rows: (string | number | boolean | null)[][]): string[] {
  const found = new Map<string, number>();
  for (const r of rows) for (const v of r) if (typeof v === "string" && COMMON_NULLS.includes(v.trim())) found.set(v.trim(), (found.get(v.trim()) ?? 0) + 1);
  return [...found.entries()].filter(([, n]) => n >= 1).map(([k]) => k);
}

/** Why a file can't stand in for a source's original, or null if it can. Extra columns are fine. */
export function relinkProblem(before: Column[], after: Column[]): string | null {
  const now = new Map(after.map((c) => [c.name, c]));
  const missing = before.filter((c) => !now.has(c.name)).map((c) => c.name);
  const changed = before.filter((c) => now.has(c.name) && now.get(c.name)!.type !== c.type).map((c) => `${c.name} (${c.type} → ${now.get(c.name)!.type})`);
  if (!missing.length && !changed.length) return null;
  const parts = [
    missing.length ? `it has no ${missing.length === 1 ? "column" : "columns"} ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""}` : null,
    changed.length ? `${changed.length === 1 ? "a column changed type" : "columns changed type"}: ${changed.slice(0, 5).join(", ")}` : null,
  ].filter(Boolean);
  return `This file doesn't match the original, so nothing was replaced: ${parts.join("; ")}. Pick the file you imported before, or add this one as new data.`;
}

const OUT_OF_ROOM =
  "Your browser ran out of storage for Arthur, so this file wasn't saved. Delete projects you no longer need, or turn off \u201cKeep a copy on this device\u201d to work with it for this session only.";

export const isQuotaError = (e: unknown) => /quota|QuotaExceeded|no space|disk is full|out of space/i.test(e instanceof Error ? `${e.name} ${e.message}` : String(e));

/** Why a file of `size` bytes won't fit in this browser's storage, or null if it should. */
export function roomProblem(size: number, est: { usage: number; quota: number } | null): string | null {
  if (!est || !est.quota) return null;
  // The database copy is roughly the file's size; leave a margin for the WAL and checkpoints.
  const need = size * 1.3;
  const left = est.quota - est.usage;
  if (need <= left) return null;
  return `This file needs about ${fmtMb(need)} of browser storage and about ${fmtMb(Math.max(0, left))} is left. Delete projects you no longer need, or turn off \u201cKeep a copy on this device\u201d to work with it for this session only.`;
}

const fmtMb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);

let askedToPersist = false;
async function ensureRoom(size: number) {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) return;
  // Ask once to keep local projects from being evicted under storage pressure. Best effort.
  if (!askedToPersist) {
    askedToPersist = true;
    await navigator.storage.persist?.().catch(() => false);
  }
  const est = await navigator.storage.estimate().catch(() => null);
  const problem = roomProblem(size, est ? { usage: est.usage ?? 0, quota: est.quota ?? 0 } : null);
  if (problem) throw new Error(problem);
}
