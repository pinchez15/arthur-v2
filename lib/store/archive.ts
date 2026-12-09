"use client";
// Portable project backup (PRD §7.1, §9): a ZIP with a versioned manifest and, optionally,
// each source table as Parquet. Validated before anything is written.
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { Project, newId } from "@/lib/model/schema";
import { getBrowserEngine } from "@/lib/engine/browser/duckdb";
import { dbNameFor, saveLocal } from "./local";

const FORMAT = "truefield-project";
/** Backups made before the rename to Truefield still import. */
const FORMATS = new Set<string | undefined>([FORMAT, "arthur-project"]);
const MAX_ARCHIVE_BYTES = 2 * 1024 ** 3;

export interface ArchivePlan {
  includeData: boolean;
  sources: { id: string; name: string; included: boolean; rows: number }[];
}

export async function exportProjectArchive(project: Project, includeData: boolean): Promise<Blob> {
  const files: Record<string, Uint8Array> = {};
  const included: string[] = [];
  if (includeData && project.mode === "local") {
    const engine = await getBrowserEngine(dbNameFor(project.id));
    for (const s of project.sources) {
      if (s.status !== "ready") continue;
      files[`data/${s.id}.parquet`] = await engine.exportParquet(s.table);
      included.push(s.id);
    }
  }
  files["manifest.json"] = strToU8(
    JSON.stringify({ format: FORMAT, formatVersion: 1, exportedAt: new Date().toISOString(), includedSources: included, project }, null, 2),
  );
  return new Blob([zipSync(files, { level: 6 }) as BlobPart], { type: "application/zip" });
}

export async function importProjectArchive(file: File): Promise<string> {
  if (file.size > MAX_ARCHIVE_BYTES) throw new Error("This backup is larger than 2 GB, which is more than a browser can import safely.");
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (f) => f.name === "manifest.json" || /^data\/[\w-]+\.parquet$/.test(f.name),
  });
  const raw = entries["manifest.json"];
  if (!raw) throw new Error("This file has no Truefield manifest.");
  const meta = JSON.parse(strFromU8(raw)) as { format?: string; includedSources?: string[]; project?: unknown };
  if (!FORMATS.has(meta.format)) throw new Error("This file is not an Truefield project backup.");
  const parsed = Project.safeParse(meta.project);
  if (!parsed.success) throw new Error(`The backup's manifest is invalid: ${parsed.error.issues[0]?.message}`);
  const project = parsed.data;
  // A new id, so importing never overwrites an existing project. Imported copies are always local.
  project.id = newId("prj");
  project.mode = "local";
  project.name = `${project.name} (imported)`;
  const engine = await getBrowserEngine(dbNameFor(project.id));
  for (const s of project.sources) {
    const buf = entries[`data/${s.id}.parquet`];
    if (buf) {
      await engine.importParquetBuffer(s.table, buf);
      s.status = "ready";
      s.stored = true;
    } else {
      s.status = "missing";
      s.stored = false;
    }
  }
  project.updatedAt = Date.now();
  await saveLocal(project);
  return project.id;
}
