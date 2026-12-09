#!/usr/bin/env node
// Deterministic benchmark fixture (spec adopted from the Codex rival in hillclimb/issues/stack-decision).
// Header "id,category,value,note\n" (23 bytes), then N rows of exactly 100 bytes including LF:
//   id       = i, zero-padded to 8 digits
//   category = i % 10
//   value    = i % 100, zero-padded to 3 digits, blank when 0 (so 1 in 100 rows is null)
//   note     = "x" padding to reach 100 bytes; every 1,000,000th row (i % 1e6 === 0) starts with the
//              privacy canary TRUEFIELD_CANARY_7f3e, same width. The privacy test must find no request carrying it.
// Usage: node bench/gen-csv.mjs <out.csv> [rows=10000000]
import fs from "node:fs";

const [out, rowsArg = "10000000"] = process.argv.slice(2);
if (!out) { console.error("usage: gen-csv.mjs <out.csv> [rows]"); process.exit(1); }
const rows = Number(rowsArg);
if (!Number.isInteger(rows) || rows < 1 || rows > 1e8) { console.error("rows must be 1..100000000"); process.exit(1); }

const HEADER = "id,category,value,note\n";
const ROW_BYTES = 100;
export const CANARY = "TRUEFIELD_CANARY_7f3e";
const row = (i) => {
  const v = i % 100;
  const head = `${String(i).padStart(8, "0")},${i % 10},${v ? String(v).padStart(3, "0") : ""},`;
  const pad = ROW_BYTES - 1 - head.length;
  const note = i % 1_000_000 === 0 ? CANARY + "x".repeat(pad - CANARY.length) : "x".repeat(pad);
  return head + note + "\n";
};

const fd = fs.openSync(out, "w");
fs.writeSync(fd, HEADER);
const CHUNK = 100_000;
for (let start = 0; start < rows; start += CHUNK) {
  let buf = "";
  for (let i = start; i < Math.min(rows, start + CHUNK); i++) buf += row(i);
  fs.writeSync(fd, buf);
}
fs.closeSync(fd);

// Expected profile, computed from the spec (not from the file) so the app can be checked against it.
const nulls = Math.ceil(rows / 100);
let sum = 0;
const byCat = Array(10).fill(0);
if (rows % 100 !== 0) console.warn("rows not a multiple of 100: expected sums below are for full cycles only");
const cycles = Math.floor(rows / 100);
for (let v = 1; v < 100; v++) { sum += v * cycles; byCat[v % 10] += v * cycles; }
console.log(JSON.stringify({
  file: out, bytes: HEADER.length + rows * ROW_BYTES, rows, columns: 4,
  value: { nulls, min: 1, max: 99, sum }, sum_value_by_category: byCat,
  canary: { text: CANARY, rows: Math.ceil(rows / 1_000_000) },
}, null, 2));
