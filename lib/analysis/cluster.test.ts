import { afterAll, beforeAll, describe, expect, it } from "vitest";
import path from "node:path";
import { NativeEngine } from "@/lib/engine/native";
import { importSql } from "@/lib/engine/ingest";
import { compileDataset } from "@/lib/query/pipeline";
import { projectWith } from "@/tests/helpers/project";
import { clusterSql, parseClusters } from "./cluster";

let db: NativeEngine;
let sql: string;
beforeAll(async () => {
  db = await NativeEngine.open();
  await db.run(importSql("src_s", path.resolve("public/samples/course_survey.csv"), { format: "csv", header: true, types: {}, nullValues: ["N/A", "-"] }));
  const cols = await db.describe("SELECT * EXCLUDE (__rid) FROM src_s LIMIT 0");
  sql = (await compileDataset(projectWith([{ id: "s", table: "src_s", columns: cols }], [{ id: "d" }]), "d")).sql;
});
afterAll(() => db.close());

describe("similar-value clusters", () => {
  it("fingerprint groups case and spacing variants", async () => {
    const r = await db.query(clusterSql(sql, "major", "fingerprint"));
    const all = parseClusters(r.rows);
    const bio = all.find((c) => c.values.includes("Biology "))!;
    expect(bio.values).toEqual(["Biology", "Biology "]);
    expect(bio.to).toBe("Biology");
    const cs = all.find((c) => c.values.includes("computer science"))!;
    expect(cs.values).toEqual(["Computer Science", "Computer  Science", "computer science"]);
  });
  it("typo method catches transpositions", async () => {
    const r = await db.query(clusterSql(sql, "major", "typo"));
    const all = parseClusters(r.rows);
    expect(all.some((c) => c.values.includes("Psychology") && c.values.includes("Pyschology"))).toBe(true);
    expect(all.some((c) => c.values.includes("Biology") && c.values.includes("Psychology"))).toBe(false);
  });
});
