"use client";
// Stores a story point's chart result in its snapshot (PRD §7.7), so the point shows exactly what
// was saved: no later relink, preparation change or edit can alter its numbers.
import { compileChart, MAX_MARKS } from "@/lib/query/chart";
import { compileDataset } from "@/lib/query/pipeline";
import { rowsToObjects } from "@/lib/engine/result";
import { useWorkspace } from "@/lib/store/workspace";
import { snapshotQuery } from "./use-query";

export async function captureStoryResult(pointId: string): Promise<void> {
  const { project, engine, updateStoryPoint } = useWorkspace.getState();
  const snap = project?.story.find((p) => p.id === pointId)?.snapshot;
  if (!project || !engine || !snap) return;
  const pinned = { ...project, datasets: snap.datasets };
  const ds = snap.datasets.find((d) => d.id === snap.worksheet.datasetId);
  if (!ds) return;
  try {
    const compiled = await compileDataset(pinned, ds.id, { describe: engine.describe });
    const q = compileChart({ worksheet: snap.worksheet, datasetSql: compiled.sql, columns: compiled.columns, calcFields: ds.calcFields });
    // The same result snapshot the sheet displayed, when it is on screen.
    const r = await snapshotQuery(q.sql);
    const values = rowsToObjects(r).slice(0, MAX_MARKS);
    const at = snap.at;
    updateStoryPoint(pointId, (sp) => {
      // Only if the snapshot is still the one this result belongs to.
      if (sp.snapshot?.at === at) sp.snapshot.result = { query: q as unknown as Record<string, unknown>, values, truncated: r.rows.length > MAX_MARKS };
    });
  } catch {
    // An incomplete chart has no result to keep; the point shows why, as the sheet does.
  }
}
