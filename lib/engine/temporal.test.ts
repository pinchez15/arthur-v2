// The browser's timestamp text must equal native DuckDB's, digit for digit (stack-v2 parity).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeData, makeTable, Table, TimestampMicrosecond, TimestampNanosecond, TimestampSecond, TimestampMillisecond, DateDay } from "apache-arrow";
import { NativeEngine } from "./native";
import { arrowToResult } from "./arrow";
import { civilFromDays, formatTimestamp } from "./temporal";

let db: NativeEngine;
beforeAll(async () => (db = await NativeEngine.open()));
afterAll(() => db.close?.());

const CASES = [
  "2024-01-02 03:04:05",
  "2024-01-02 03:04:05.5",
  "2024-01-02 03:04:05.123456",
  "2024-02-29 23:59:59.999999",
  "1969-12-31 23:59:59.999999",
  "1970-01-01 00:00:00.000001",
  "1900-03-01 00:00:00.00012",
  "0044-03-15 12:00:00",
  "9999-12-31 23:59:59.999999",
];

describe("timestamp text parity", () => {
  it("matches native for every unit, from the raw integers", async () => {
    for (const [unit, type, epoch] of [
      [0, "TIMESTAMP_S", "epoch"],
      [1, "TIMESTAMP_MS", "epoch_ms"],
      [2, "TIMESTAMP", "epoch_us"],
      [3, "TIMESTAMP_NS", "epoch_ns"],
    ] as const) {
      const sql = CASES.filter((c) => unit < 3 || (c >= "1678" && c < "2262")).map((c) => `SELECT '${c}'::${type} AS t, ${epoch}('${c}'::${type})::BIGINT AS e`).join(" UNION ALL ");
      const r = await db.query(sql);
      for (const [text, e] of r.rows) expect([type, formatTimestamp(BigInt(e as number | string), unit)]).toEqual([type, text]);
    }
  });

  it("matches native TIMESTAMPTZ text in UTC", async () => {
    const r = await db.query(`SELECT TIMESTAMPTZ '2024-01-02 03:04:05.1+00' AS t, epoch_us(TIMESTAMPTZ '2024-01-02 03:04:05.1+00') AS e`);
    expect(formatTimestamp(BigInt(r.rows[0]![1] as number), 2, true)).toBe(r.rows[0]![0]);
  });

  it("matches native DATE text, including early years", async () => {
    const r = await db.query(`SELECT d::VARCHAR, (d - DATE '1970-01-01')::INT FROM (VALUES (DATE '2024-02-29'), (DATE '1969-12-31'), (DATE '0044-03-15'), (DATE '1600-01-01')) v(d)`);
    for (const [text, days] of r.rows) expect(civilFromDays(days as number)).toBe(text);
  });

  it("the Arrow converter keeps microseconds and nanoseconds", () => {
    const us = 1704164645123456n;
    const t = new Table({
      s: makeData({ type: new TimestampSecond(), data: new BigInt64Array([1704164645n]) }),
      ms: makeData({ type: new TimestampMillisecond(), data: new BigInt64Array([1704164645120n]) }),
      us: makeData({ type: new TimestampMicrosecond(), data: new BigInt64Array([us]) }),
      ns: makeData({ type: new TimestampNanosecond(), data: new BigInt64Array([us * 1000n + 789n]) }),
      tz: makeData({ type: new TimestampMicrosecond("UTC"), data: new BigInt64Array([us]) }),
      d: makeData({ type: new DateDay(), data: new Int32Array([19782]) }),
    });
    const r = arrowToResult(t);
    expect(r.rows[0]).toEqual(["2024-01-02 03:04:05", "2024-01-02 03:04:05.12", "2024-01-02 03:04:05.123456", "2024-01-02 03:04:05.123456789", "2024-01-02 03:04:05.123456+00", "2024-02-29"]);
    expect(r.columns.map((c) => c.rawType)).toEqual(["TIMESTAMP_S", "TIMESTAMP_MS", "TIMESTAMP", "TIMESTAMP_NS", "TIMESTAMP WITH TIME ZONE", "DATE"]);
  });
});
