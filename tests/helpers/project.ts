import type { Column, Dataset, Project, Source, Step } from "@/lib/model/schema";
import { emptyProject } from "@/lib/model/schema";

export function projectWith(sources: { id: string; table: string; columns: Column[]; rowCount?: number }[], datasets: Partial<Dataset>[] = []): Project {
  const p = emptyProject("Test", "local", "prj_test");
  p.sources = sources.map(
    (s): Source => ({
      id: s.id,
      name: s.id,
      fileName: `${s.id}.csv`,
      size: 0,
      options: { format: "csv", header: true, nullValues: [], types: {} },
      table: s.table,
      columns: s.columns,
      rowCount: s.rowCount ?? 0,
      stored: true,
      status: "ready",
      addedAt: 0,
      version: 1,
    }),
  );
  p.datasets = datasets.map(
    (d, i): Dataset => ({
      id: d.id ?? `ds${i}`,
      name: d.name ?? `ds${i}`,
      base: d.base ?? { kind: "source", sourceId: sources[0]!.id },
      steps: d.steps ?? [],
      cursor: d.cursor ?? d.steps?.length ?? 0,
      calcFields: d.calcFields ?? [],
    }),
  );
  return p;
}

let n = 0;
export function step<T extends Step["op"]>(op: T, rest: Omit<Extract<Step, { op: T }>, "op" | "id" | "at">): Step {
  return { op, id: `st${++n}`, at: 0, ...rest } as unknown as Step;
}
