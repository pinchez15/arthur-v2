// Profiling against the real penguins sample: NA markers become blanks, counts are exact.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import path from "node:path";
import { NativeEngine } from "@/lib/engine/native";
import { importSql } from "@/lib/engine/ingest";
import type { Column } from "@/lib/model/schema";
import { compileDataset } from "@/lib/query/pipeline";
import { projectWith } from "@/tests/helpers/project";
import { distributionsSql, issuesFor, miniHistSql, parseDistributions, parseProfile, profileSql, topValuesSql } from "./profile";

let db: NativeEngine;
let cols: Column[];
let sql: string;

beforeAll(async () => {
  db = await NativeEngine.open();
  await db.run(importSql("src_p", path.resolve("public/samples/penguins.csv"), { format: "csv", header: true, types: {}, nullValues: ["NA"] }));
  cols = await db.describe("SELECT * EXCLUDE (__rid) FROM src_p LIMIT 0");
  sql = (await compileDataset(projectWith([{ id: "s", table: "src_p", columns: cols }], [{ id: "d" }]), "d")).sql;
});
afterAll(() => db.close());

describe("profile on penguins", () => {
  it("types NA columns as numbers and counts blanks", async () => {
    expect(cols.find((c) => c.name === "body_mass_g")?.type).toBe("BIGINT");
    expect(cols.find((c) => c.name === "bill_length_mm")?.type).toBe("DOUBLE");
    const p = parseProfile(await db.query(profileSql(sql, cols)), cols);
    expect(p.rows).toBe(344);
    const mass = p.columns.find((c) => c.name === "body_mass_g")!;
    expect(mass.nulls).toBe(2);
    expect(mass.min).toBe(2700);
    expect(mass.max).toBe(6300);
    expect(p.columns.find((c) => c.name === "sex")!.nulls).toBe(11);
    expect(issuesFor(mass).map((i) => i.kind)).toEqual(["nulls"]);
  });
  it("top values and histogram", async () => {
    const top = await db.query(topValuesSql(sql, "species"));
    expect(top.rows[0]).toEqual(["Adelie", 152]);
    const h = await db.query(miniHistSql(sql, "body_mass_g"));
    expect(h.rows.reduce((a, r) => a + Number(r[1]), 0)).toBe(342);
  });
  it("all distributions in one query match the per-column queries", async () => {
    const d = parseDistributions((await db.query(distributionsSql(sql, cols))).rows, cols);
    expect(d.get("species")!.top![0]).toEqual({ value: "Adelie", n: 152 });
    expect(d.get("body_mass_g")!.hist!.reduce((a, b) => a + b, 0)).toBe(342);
    expect(d.get("sex")!.top!.find((t) => t.value === null)!.n).toBe(11);
  });
});
