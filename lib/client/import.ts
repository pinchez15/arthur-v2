"use client";
// Adds a file to the open project as a new source + dataset (local mode). PRD §7.2.
import type { ImportOptions, Source } from "@/lib/model/schema";
import { newId } from "@/lib/model/schema";
import { useWorkspace } from "@/lib/store/workspace";

export async function sha256(file: File): Promise<string | undefined> {
  // Hashing very large files in the main thread is slow; fingerprint by streaming in chunks only up to 256 MB.
  if (file.size > 256 * 1024 * 1024 || !crypto.subtle) return undefined;
  const buf = await file.arrayBuffer();
  const h = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function tableNameFor(sourceId: string) {
  return `src_${sourceId.replace(/^src_/, "")}`;
}

export async function importLocalFile(file: File, options: ImportOptions, opts: { name?: string; stored?: boolean; replaceSourceId?: string } = {}): Promise<{ sourceId: string; datasetId: string }> {
  const ws = useWorkspace.getState();
  const engine = ws.engine;
  if (!engine?.importFile) throw new Error("The data engine isn't ready yet.");
  const existing = opts.replaceSourceId ? ws.project?.sources.find((s) => s.id === opts.replaceSourceId) : undefined;
  const sourceId = existing?.id ?? newId("src");
  const table = existing?.table ?? tableNameFor(sourceId);
  const { columns, rowCount } = await engine.importFile(file, table, options, { temp: opts.stored === false });
  const hash = await sha256(file).catch(() => undefined);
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
        if (existing && existing.sha256 && hash && existing.sha256 !== hash) src.name = existing.name;
        p.sources[i] = src;
      } else p.sources.push(src);
      if (!p.datasets.some((d) => d.id === datasetId)) {
        p.datasets.push({ id: datasetId, name: src.name, base: { kind: "source", sourceId }, steps: [], cursor: 0, calcFields: [] });
      }
      if (p.assignment.enabled) p.assignment.done.add = true;
    },
    { audit: { datasetId, action: existing ? "relink" : "import", op: "import", summary: `${existing ? "Re-imported" : "Imported"} ${file.name} (${rowCount.toLocaleString()} rows, ${columns.length} columns)`, rowsBefore: null, rowsAfter: rowCount, reversible: false } },
  );
  ws.bumpData();
  return { sourceId, datasetId };
}

export const COMMON_NULLS = ["NA", "N/A", "n/a", "null", "NULL", "None", "-", "."];

/** Find text values in a preview that look like "missing" markers. */
export function detectNullMarkers(rows: (string | number | boolean | null)[][]): string[] {
  const found = new Map<string, number>();
  for (const r of rows) for (const v of r) if (typeof v === "string" && COMMON_NULLS.includes(v.trim())) found.set(v.trim(), (found.get(v.trim()) ?? 0) + 1);
  return [...found.entries()].filter(([, n]) => n >= 1).map(([k]) => k);
}
