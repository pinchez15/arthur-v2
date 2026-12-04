import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NativeEngine } from "@/lib/engine/native";
import { checkSerialized, precheck, serializeProbe } from "./guard";

let db: NativeEngine;
beforeAll(async () => (db = await NativeEngine.open()));
afterAll(() => db.close());

async function guard(sql: string) {
  const pre = precheck(sql);
  if (!pre.ok) return pre;
  const r = await db.query(serializeProbe(sql));
  return checkSerialized(String(r.rows[0]![0]));
}

describe("SQL guard", () => {
  it.each([
    "SELECT * FROM input",
    "with a as (select 1 x) select x from a",
    "select major, avg(score) from input group by 1 order by 2 desc",
    "select 'it''s; fine' as s",
  ])("allows %s", async (q) => expect((await guard(q)).ok).toBe(true));

  it.each([
    ["select 1; select 2", /one query/],
    ["copy (select 1) to 'x.csv'", /Only SELECT/],
    ["attach 'x.db'", /Only SELECT/],
    ["install httpfs", /Only SELECT/],
    ["set threads=8", /Only SELECT/],
    ["pragma version", /Only SELECT/],
    ["create table t(a int)", /Only SELECT/],
    ["delete from input", /Only SELECT/],
    ["select * from read_csv('/etc/passwd')", /read_csv/],
    ["select * from (select * from read_text('/etc/hosts'))", /read_text/],
    ["with x as (select * from read_parquet('https://e.com/a.parquet')) select * from x", /read_parquet/],
    ["select * from duckdb_settings()", /duckdb_settings/],
    ["", /Write a query/],
    ["selec 1", /syntax/i],
  ])("refuses %s", async (q, re) => {
    const r = await guard(q);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(re);
  });
});
