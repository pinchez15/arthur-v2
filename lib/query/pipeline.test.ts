import { afterAll, beforeAll, describe, expect, it } from "vitest";
import path from "node:path";
import { NativeEngine } from "@/lib/engine/native";
import { importSql } from "@/lib/engine/ingest";
import { rowsToObjects } from "@/lib/engine/result";
import { compileDataset, CompileError } from "./pipeline";
import { projectWith, step } from "@/tests/helpers/project";
import type { Column, Step } from "@/lib/model/schema";

const FIXTURE = path.resolve("tests/fixtures/students.csv");
let db: NativeEngine;
let cols: Column[];

beforeAll(async () => {
  db = await NativeEngine.open();
  await db.run(importSql("src_students", FIXTURE, { format: "csv", header: true, nullValues: [], types: {} }));
  cols = (await db.describe(`SELECT * EXCLUDE (__rid) FROM src_students LIMIT 0`)) as Column[];
});
afterAll(() => db.close());

async function run(steps: Step[], cursor?: number) {
  const p = projectWith([{ id: "s1", table: "src_students", columns: cols }], [{ id: "d1", steps, cursor }]);
  const c = await compileDataset(p, "d1", { describe: (s) => db.describe(s) });
  const r = await db.query(`SELECT * EXCLUDE (__rid) FROM (${c.sql}) ORDER BY __rid`);
  return { rows: rowsToObjects(r), columns: c.columns, stepColumns: c.stepColumns, sql: c.sql };
}

describe("import", () => {
  it("keeps file order in __rid and infers types", async () => {
    const r = await db.query("SELECT __rid, id FROM src_students ORDER BY __rid");
    expect(r.rows).toEqual([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6]]);
    expect(cols.find((c) => c.name === "score")?.type).toBe("BIGINT");
    expect(cols.find((c) => c.name === "fee")?.type).toBe("VARCHAR");
  });
});

describe("steps", () => {
  it("rename", async () => {
    const r = await run([step("rename", { column: "major", to: "Major field" })]);
    expect(r.columns.map((c) => c.name)).toContain("Major field");
    expect(r.rows[0]!["Major field"]).toBe("math");
  });

  it("rename refuses a collision", async () => {
    await expect(run([step("rename", { column: "major", to: "name" })])).rejects.toBeInstanceOf(CompileError);
  });

  it("trim collapses inner whitespace and blanks become null", async () => {
    const r = await run([step("trim", { columns: ["name"] })]);
    expect(r.rows[0]!.name).toBe("Ada Lovelace");
  });

  it("title case", async () => {
    const r = await run([step("case", { column: "major", mode: "title" })]);
    expect(r.rows.map((x) => x.major)).toEqual(["Math", "Computer Science", "Computer Science", "Math", "Math", "Math"]);
  });

  it("cast currency text to decimal, failures become null", async () => {
    const r = await run([step("cast", { column: "fee", to: "DOUBLE" })]);
    expect(r.rows.map((x) => x.fee)).toEqual([1200.5, 950, 1100, 1200.5, null, 1200.5]);
    expect(r.columns.find((c) => c.name === "fee")?.type).toBe("DOUBLE");
  });

  it("cast day-first dates with an explicit format", async () => {
    const r = await run([step("cast", { column: "enrolled", to: "DATE", format: "%d/%m/%Y" })]);
    expect(r.rows.map((x) => x.enrolled)).toEqual(["2024-09-03", "2024-09-15", "2024-10-01", "2024-09-03", "2024-09-20", "2024-09-03"]);
  });

  it("replace exact and fill nulls", async () => {
    const r = await run([
      step("replace", { column: "major", find: "MATH", with: "math", match: "exact" }),
      step("fill_null", { column: "score", value: 0 }),
    ]);
    expect(r.rows[4]!.major).toBe("math");
    expect(r.rows[2]!.score).toBe(0);
  });

  it("split and combine", async () => {
    const r = await run([
      step("split", { column: "city_state", delimiter: ",", into: ["city", "state"], keep: false }),
      step("combine", { columns: ["state", "city"], separator: "/", as: "where", keep: true }),
    ]);
    expect(r.rows[0]).toMatchObject({ city: "Boston", state: "MA", where: "MA/Boston" });
    expect(r.columns.map((c) => c.name)).not.toContain("city_state");
  });

  it("filter with and/or, null-safe", async () => {
    const r = await run([step("filter", { conditions: [{ column: "score", op: ">=", value: 90 }], combine: "and" })]);
    expect(r.rows.map((x) => x.id)).toEqual([1, 4, 5, 6]);
    const r2 = await run([step("filter", { conditions: [{ column: "score", op: "is_null" }, { column: "id", op: "=", value: 2 }], combine: "or" })]);
    expect(r2.rows.map((x) => x.id)).toEqual([2, 3]);
  });

  it("filter in / not in with null", async () => {
    const r = await run([step("filter", { conditions: [{ column: "score", op: "not_in", values: [91, null] }], combine: "and" })]);
    expect(r.rows.map((x) => x.id)).toEqual([2, 5]);
  });

  it("remove columns", async () => {
    const r = await run([step("remove_columns", { columns: ["fee", "city_state"] })]);
    expect(Object.keys(r.rows[0]!)).toEqual(["id", "name", "major", "score", "enrolled"]);
  });

  it("dedupe by keys keeps first or last by file order", async () => {
    const clean = [step("trim", { columns: ["name"] }), step("case", { column: "name", mode: "title" })];
    const first = await run([...clean, step("dedupe", { keys: ["name"], keep: "first" })]);
    expect(first.rows.map((x) => x.id)).toEqual([1, 2, 3, 5]);
    const last = await run([...clean, step("dedupe", { keys: ["name"], keep: "last" })]);
    expect(last.rows.map((x) => x.id)).toEqual([2, 3, 5, 6]);
  });

  it("exact duplicate rows (all columns)", async () => {
    const r = await run([step("remove_columns", { columns: ["id"] }), step("dedupe", { keys: [], keep: "first" })]);
    expect(r.rows.length).toBe(5);
  });

  it("cluster merge maps only approved values", async () => {
    const r = await run([
      step("cluster_merge", { column: "major", method: "fingerprint", clusters: [{ values: ["math", "Math", "MATH"], to: "Math" }] }),
    ]);
    expect(r.rows.map((x) => x.major)).toEqual(["Math", "Computer Science", "computer science", "Math", "Math", "Math"]);
  });

  it("user SQL step sees the previous step as input", async () => {
    const r = await run([
      step("case", { column: "major", mode: "lower" }),
      step("sql", { sql: "SELECT major, count(*) AS n FROM input GROUP BY major ORDER BY major" }),
    ]);
    expect(r.rows).toEqual([
      { major: "computer science", n: 2 },
      { major: "math", n: 4 },
    ]);
  });

  it("undo cursor applies only the first steps and tracks schema per step", async () => {
    const steps = [step("remove_columns", { columns: ["fee"] }), step("rename", { column: "name", to: "student" })];
    const r = await run(steps, 1);
    expect(r.columns.map((c) => c.name)).toContain("name");
    expect(r.stepColumns.length).toBe(2);
    expect(r.stepColumns[1]!.map((c) => c.name)).not.toContain("fee");
  });

  it("quotes hostile identifiers and literals", async () => {
    const r = await run([
      step("rename", { column: "major", to: 'x"; DROP TABLE src_students; --' }),
      step("replace", { column: "name", find: "'; DROP TABLE src_students; --", with: "o'neil", match: "exact" }),
    ]);
    expect(r.rows.length).toBe(6);
    expect((await db.query("SELECT count(*) FROM src_students")).rows[0]![0]).toBe(6);
  });
});

describe("join and union", () => {
  beforeAll(async () => {
    await db.run(`CREATE OR REPLACE TABLE src_majors AS SELECT (row_number() OVER () - 1)::BIGINT AS __rid, * FROM (VALUES ('math', 'Science'), ('computer science', 'Engineering'), ('art', 'Humanities')) t(major, school)`);
  });

  it("left join keeps every left row and renames collisions", async () => {
    const mcols = await db.describe("SELECT * EXCLUDE (__rid) FROM src_majors LIMIT 0");
    const p = projectWith(
      [
        { id: "s1", table: "src_students", columns: cols },
        { id: "s2", table: "src_majors", columns: mcols },
      ],
      [
        { id: "a", base: { kind: "source", sourceId: "s1" }, steps: [step("case", { column: "major", mode: "lower" })] },
        { id: "b", base: { kind: "source", sourceId: "s2" } },
        { id: "j", base: { kind: "join", left: "a", right: "b", type: "left", on: [{ left: "major", right: "major" }], rename: { major: "major_lookup" } } },
      ],
    );
    const c = await compileDataset(p, "j");
    const r = rowsToObjects(await db.query(`SELECT * FROM (${c.sql}) ORDER BY __rid`));
    expect(r.length).toBe(6);
    expect(r.map((x) => x.school)).toEqual(["Science", "Engineering", "Engineering", "Science", "Science", "Science"]);
    expect(c.columns.map((x) => x.name)).toContain("major_lookup");
  });

  it("union by name fills missing columns with null", async () => {
    const mcols = await db.describe("SELECT * EXCLUDE (__rid) FROM src_majors LIMIT 0");
    const p = projectWith(
      [
        { id: "s1", table: "src_majors", columns: mcols },
        { id: "s2", table: "src_majors", columns: mcols },
      ],
      [
        { id: "a", base: { kind: "source", sourceId: "s1" } },
        { id: "b", base: { kind: "source", sourceId: "s2" }, steps: [step("remove_columns", { columns: ["school"] })] },
        { id: "u", base: { kind: "union", inputs: ["a", "b"] } },
      ],
    );
    const c = await compileDataset(p, "u");
    const r = rowsToObjects(await db.query(`SELECT * EXCLUDE (__rid) FROM (${c.sql}) ORDER BY __rid`));
    expect(r.length).toBe(6);
    expect(r[3]).toEqual({ major: "math", school: null });
  });
});
