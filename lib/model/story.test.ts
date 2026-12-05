// PRD §7.7: a story point keeps the chart state it was saved with, and says when the sheet or data moved on.
import { describe, expect, it } from "vitest";
import { storyDrift, storySnapshot, Worksheet } from "./schema";
import { projectWith } from "@/tests/helpers/project";

const setup = () => {
  const p = projectWith([{ id: "src_a", table: "src_a", columns: [{ name: "major", type: "VARCHAR", rawType: "VARCHAR" }] }], [{ id: "ds0" }]);
  p.sources[0]!.sha256 = "aaa";
  p.worksheets = [Worksheet.parse({ id: "ws1", name: "Majors", datasetId: "ds0", chart: "bar", x: { field: "major" }, createdAt: 0, updatedAt: 0 })];
  return p;
};

describe("story snapshots", () => {
  it("pin the sheet, including an empty filter list, so later sheet edits don't change the point", () => {
    const p = setup();
    const snap = storySnapshot(p, "ws1")!;
    expect(snap.worksheet.filters).toEqual([]);
    expect(storyDrift(p, snap)).toEqual({ sheet: false, data: false });

    // The sheet gains a filter and a new encoding; the point still holds the saved state.
    p.worksheets[0]!.filters.push({ field: "major", kind: "values", values: ["Math"], exclude: false } as never);
    p.worksheets[0]!.chart = "line";
    expect(snap.worksheet.filters).toEqual([]);
    expect(snap.worksheet.chart).toBe("bar");
    expect(storyDrift(p, snap)).toEqual({ sheet: true, data: false });
  });

  it("notice a preparation step added after saving, but not a rename or notes", () => {
    const p = setup();
    const snap = storySnapshot(p, "ws1")!;
    p.worksheets[0]!.name = "Renamed";
    p.worksheets[0]!.notes = "a note";
    expect(storyDrift(p, snap).sheet).toBe(false);
    p.datasets[0]!.steps.push({ id: "s1", op: "drop", columns: ["major"] } as never);
    p.datasets[0]!.cursor = 1;
    expect(storyDrift(p, snap).sheet).toBe(true);
  });

  it("flag different data after a relink, but not the same file relinked", () => {
    const p = setup();
    const snap = storySnapshot(p, "ws1")!;
    p.sources[0]!.version = 2; // relinked with identical contents
    expect(storyDrift(p, snap).data).toBe(false);
    p.sources[0]!.sha256 = "bbb";
    expect(storyDrift(p, snap).data).toBe(true);
  });
});

describe("story results", () => {
  it("keep the saved numbers after the data behind the sheet changes", async () => {
    const { NativeEngine } = await import("@/lib/engine/native");
    const { useWorkspace } = await import("@/lib/store/workspace");
    const { captureStoryResult } = await import("@/lib/client/story-capture");
    const { clearQueryCache } = await import("@/lib/client/use-query");
    const e = await NativeEngine.open();
    await e.run("CREATE TABLE src_a AS SELECT row_number() OVER () AS __rid, * FROM (VALUES ('Math'), ('Math'), ('Bio')) t(major)");
    const p = setup();
    p.worksheets[0]!.y = { field: "major", agg: "count", timeUnit: "none" } as never;
    clearQueryCache();
    useWorkspace.setState({ project: p, engine: { mode: "local", query: (s: string) => e.query(s), describe: (s: string) => e.describe(s) } as never, dataVersion: 1 });
    const id = useWorkspace.getState().addStoryPoint({ worksheetId: "ws1" });
    await captureStoryResult(id);
    const saved = () => useWorkspace.getState().project!.story.find((s) => s.id === id)!.snapshot!.result!;
    const before = JSON.stringify(saved().values);
    expect(saved().values.length).toBe(2);

    // The source is relinked with different contents (new data version); the point's numbers stay.
    await e.run("DELETE FROM src_a WHERE major = 'Bio'");
    useWorkspace.setState({ dataVersion: 2 });
    expect(JSON.stringify(saved().values)).toBe(before);
    e.close();
  });
});
