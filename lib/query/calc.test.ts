import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NativeEngine } from "@/lib/engine/native";
import type { Column } from "@/lib/model/schema";
import { compileFormula, FormulaError } from "./calc";

const cols: Column[] = [
  { name: "score", type: "BIGINT" },
  { name: "fee", type: "DOUBLE" },
  { name: "Total sales", type: "DOUBLE" },
  { name: "name", type: "VARCHAR" },
  { name: "enrolled", type: "DATE" },
];
let db: NativeEngine;
beforeAll(async () => {
  db = await NativeEngine.open();
  await db.run(`CREATE TABLE t AS SELECT * FROM (VALUES (91, 1200.5, 10.0, ' ada ', DATE '2024-09-03'), (70, 0.0, 5.0, 'bo', DATE '2023-01-15'), (NULL, NULL, 0.0, NULL, NULL)) v(score, fee, "Total sales", name, enrolled)`);
});
afterAll(() => db.close());

const evalRow = async (f: string) => {
  const c = compileFormula(f, cols);
  const r = await db.query(c.aggregate ? `SELECT ${c.sql} FROM t` : `SELECT ${c.sql} FROM t`);
  return { c, values: r.rows.map((x) => x[0]) };
};

describe("formulas", () => {
  it("arithmetic with bracketed names and safe division", async () => {
    const { values, c } = await evalRow("[Total sales] / [fee]");
    expect(c.type).toBe("DOUBLE");
    expect(values[0]).toBeCloseTo(10 / 1200.5);
    expect(values[1]).toBeNull();
  });
  it("IF, comparison and text", async () => {
    const { values } = await evalRow('IF(score >= 90, "A", "B")');
    expect(values).toEqual(["A", "B", "B"]);
  });
  it("string functions and concat operator", async () => {
    const { values } = await evalRow('UPPER(TRIM(name)) & "!"');
    expect(values).toEqual(["ADA!", "BO!", "!"]);
  });
  it("date parts and DATEDIFF", async () => {
    expect((await evalRow("YEAR(enrolled)")).values).toEqual([2024, 2023, null]);
    expect((await evalRow('DATEDIFF("day", enrolled, DATETRUNC("year", enrolled))')).values).toEqual([-246, -14, null]);
  });
  it("aggregates are flagged", async () => {
    const { c, values } = await evalRow("ROUND(SUM(fee) / COUNT(score), 2)");
    expect(c.aggregate).toBe(true);
    expect(values).toEqual([600.25]);
  });
  it.each([
    ["[nope] + 1", /no field named "nope"/],
    ["SUM(SUM(fee))", /can't contain another summary/],
    ['READ_CSV("/etc/passwd")', /Unknown function READ_CSV/],
    ["score +", /ends too early/],
    ["score; DROP TABLE t", /Unexpected character/],
    ['DATEDIFF("eon", enrolled, enrolled)', /unit/],
    ["ROUND()", /ROUND takes 1–2 inputs/],
  ])("rejects %s", (f, re) => {
    expect(() => compileFormula(f, cols)).toThrowError(re);
    try {
      compileFormula(f, cols);
    } catch (e) {
      expect(e).toBeInstanceOf(FormulaError);
    }
  });
  it("string literal cannot break out of quoting", async () => {
    const { values } = await evalRow(`"x'); DROP TABLE t; --"`);
    expect(values[0]).toBe("x'); DROP TABLE t; --");
    expect((await db.query("SELECT count(*) FROM t")).rows[0]![0]).toBe(3);
  });
});
