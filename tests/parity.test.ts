// Same compiled SQL on DuckDB-Wasm (browser/local mode) and native DuckDB (server mode).
// Every cell must match. PRD §7.5, §11; decision D10.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import path from "node:path";
import { NativeEngine } from "@/lib/engine/native";
import { importSql } from "@/lib/engine/ingest";
import type { QueryResult } from "@/lib/engine/result";
import type { Column, Step, Worksheet } from "@/lib/model/schema";
import { compileChart } from "@/lib/query/chart";
import { compileDataset } from "@/lib/query/pipeline";
import { projectWith, step } from "@/tests/helpers/project";
import { WasmEngine } from "@/tests/helpers/wasm";

let native: NativeEngine;
let wasm: WasmEngine;
const engines = () => [native, wasm] as const;
let studentCols: Column[];
let benchCols: Column[];

beforeAll(async () => {
  native = await NativeEngine.open();
  wasm = await WasmEngine.open();
  for (const e of engines()) {
    await e.run(importSql("src_students", path.resolve("tests/fixtures/students.csv"), { format: "csv", header: true, nullValues: [], types: {} }));
    await e.run(importSql("src_bench", path.resolve("tests/fixtures/bench-10k.csv"), { format: "csv", header: true, nullValues: [], types: { id: "BIGINT", value: "BIGINT" } }));
  }
  studentCols = await native.describe("SELECT * EXCLUDE (__rid) FROM src_students LIMIT 0");
  benchCols = await native.describe("SELECT * EXCLUDE (__rid) FROM src_bench LIMIT 0");
});
afterAll(() => {
  native.close();
  wasm.close();
});

const typesOf = (r: QueryResult) => r.columns.map((c) => [c.name, c.type]);

async function same(sql: string) {
  const a = await native.query(sql);
  const b = await wasm.query(sql);
  expect(typesOf(b)).toEqual(typesOf(a));
  expect(b.rows).toEqual(a.rows);
  return a;
}

it("both engines run the same DuckDB core", async () => {
  const a = await native.query("SELECT version(), (SELECT source_id FROM pragma_version())");
  const b = await wasm.query("SELECT version(), (SELECT source_id FROM pragma_version())");
  expect(b.rows).toEqual(a.rows);
});

describe("pipeline parity", () => {
  const cases: [string, Step[]][] = [
    ["raw import incl. dates", []],
    ["trim + title case + dedupe", [step("trim", { columns: ["name"] }), step("case", { column: "name", mode: "title" }), step("dedupe", { keys: ["name"], keep: "last" })]],
    ["cast currency + split + combine", [step("cast", { column: "fee", to: "DOUBLE" }), step("split", { column: "city_state", delimiter: ",", into: ["city", "state"], keep: false }), step("combine", { columns: ["city", "state"], separator: " / ", as: "place", keep: true })]],
    ["filter + fill + replace", [step("fill_null", { column: "score", value: 0 }), step("filter", { conditions: [{ column: "score", op: "<", value: 92 }], combine: "and" }), step("replace", { column: "major", find: "math", with: "Mathematics", match: "contains" })]],
  ];
  it.each(cases)("%s", async (_n, steps) => {
    const p = projectWith([{ id: "s", table: "src_students", columns: studentCols }], [{ id: "d", steps }]);
    const c = await compileDataset(p, "d", { describe: (s) => native.describe(s) });
    const r = await same(`${c.sql} ORDER BY __rid`);
    expect(r.rows.length).toBeGreaterThan(0);
  });
});

describe("chart parity on the benchmark fixture", () => {
  const base = { id: "w", name: "w", datasetId: "d", detail: [], filters: [], createdAt: 0, updatedAt: 0, format: { sort: "none", numberFormat: "auto", palette: "categorical", showLabels: false, nulls: "show" } } as const;
  const F = (field: string, agg: "none" | "sum" | "avg" | "median" | "count_distinct" = "none") => ({ field, agg, timeUnit: "none" as const });
  const charts: [string, Partial<Worksheet>][] = [
    ["bar sum", { chart: "bar", x: F("category"), y: F("value", "sum") }],
    ["bar avg desc", { chart: "bar", x: F("category"), y: F("value", "avg"), format: { ...base.format, sort: "desc" } }],
    ["line median", { chart: "line", x: F("category"), y: F("value", "median") }],
    ["histogram", { chart: "histogram", x: F("value") }],
    ["boxplot by category", { chart: "boxplot", x: F("category"), y: F("value") }],
    ["scatter sample", { chart: "scatter", x: F("id"), y: F("value") }],
    ["heatmap distinct", { chart: "heatmap", x: F("category"), y: F("category"), color: F("value", "count_distinct") }],
    ["top-n filter", { chart: "bar", x: F("category"), y: F("value", "sum"), filters: [{ id: "f", kind: "top_n", field: "category", n: 4, by: F("value", "sum"), direction: "bottom" }] }],
  ];
  it.each(charts)("%s", async (_n, w) => {
    const p = projectWith([{ id: "s", table: "src_bench", columns: benchCols }], [{ id: "d" }]);
    const ds = await compileDataset(p, "d");
    const q = compileChart({ worksheet: { ...base, ...w } as Worksheet, datasetSql: ds.sql, columns: ds.columns, calcFields: [{ id: "c", name: "band", expr: 'IF(value > 50, "hi", "lo")' }] });
    await same(q.sql);
  });
});

// Analysis queries must not depend on extensions the browser doesn't load (json, etc.).
describe("analysis SQL parity (no extensions)", () => {
  it("profile, distributions and clusters match on the survey sample", async () => {
    const { profileSql, distributionsSql } = await import("@/lib/analysis/profile");
    const { clusterSql } = await import("@/lib/analysis/cluster");
    for (const e of engines()) await e.run(importSql("src_survey", path.resolve("public/samples/course_survey.csv"), { format: "csv", header: true, nullValues: ["N/A", "-"], types: {} }));
    const cols = await native.describe("SELECT * EXCLUDE (__rid) FROM src_survey LIMIT 0");
    const sql = (await compileDataset(projectWith([{ id: "s", table: "src_survey", columns: cols }], [{ id: "d" }]), "d")).sql;
    await same(profileSql(sql, cols));
    await same(`${distributionsSql(sql, cols)} ORDER BY 1, 3 DESC, 2`);
    await same(clusterSql(sql, "major", "fingerprint"));
    await same(clusterSql(sql, "major", "typo"));
  });
});

describe("exact numbers on both paths", () => {
  // Integers past 2^53 can't be JavaScript numbers; both engines must give the same exact digits.
  it.each([
    ["sum past 2^53", "SELECT sum(x) AS s FROM (VALUES (9007199254740992::BIGINT), (1::BIGINT)) t(x)"],
    ["negative hugeint", "SELECT -170141183460469231731687303715884105727::HUGEINT AS h"],
    ["whole decimal(38,0)", "SELECT 12345678901234567890123456789::DECIMAL(38,0) AS d"],
    ["safe hugeint", "SELECT 42::HUGEINT AS h, -7::DECIMAL(18,0) AS d"],
    ["fractional decimals", "SELECT 1.25::DECIMAL(5,2) AS a, -0.001::DECIMAL(10,3) AS b, avg(x) AS c FROM (VALUES (1), (2)) t(x)"],
    ["bigint extremes", "SELECT 9223372036854775807::BIGINT AS a, (-9223372036854775807 - 1)::BIGINT AS b, 9007199254740991::BIGINT AS c"],
  ])("%s", async (_n, sql) => {
    const r = await same(sql);
    expect(r.rows[0]!.every((v) => v !== undefined)).toBe(true);
  });

  it("keeps the 2^53 + 1 sum exact", async () => {
    const r = await same("SELECT sum(x) AS s FROM (VALUES (9007199254740992::BIGINT), (1::BIGINT)) t(x)");
    expect(r.rows[0]![0]).toBe("9007199254740993");
  });
});
