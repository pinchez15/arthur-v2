// PRD §7.8/§10: an export draws the same result snapshot the preview showed, rerun only when the data changes.
import { describe, expect, it } from "vitest";
import { useWorkspace } from "@/lib/store/workspace";
import { clearQueryCache, resultHash, snapshotQuery } from "./use-query";

describe("export result snapshots", () => {
  it("reuse the first result until the data version changes", async () => {
    let runs = 0;
    // An engine whose answer changes on every run, as a non-deterministic or changed source would.
    const engine = { query: async () => ({ columns: [{ name: "n", type: "BIGINT", rawType: "BIGINT" }], rows: [[++runs]] }) };
    clearQueryCache();
    useWorkspace.setState({ engine: engine as never, dataVersion: 1 });
    const a = await snapshotQuery("SELECT 1");
    const b = await snapshotQuery("SELECT 1");
    expect(runs).toBe(1);
    expect(resultHash(b.rows)).toBe(resultHash(a.rows));
    useWorkspace.setState({ dataVersion: 2 });
    const c = await snapshotQuery("SELECT 1");
    expect(runs).toBe(2);
    expect(resultHash(c.rows)).not.toBe(resultHash(a.rows));
  });
});
