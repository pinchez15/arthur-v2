#!/usr/bin/env node
// PRD §8 launch target: a 1 GB CSV in a local project on a modern laptop, without freezing the UI.
// Drives the real app in system Chrome and prints JSON measurements:
//   import time, the longest main-thread task during import, profile and deep-grid latency,
//   an aggregate chart query, reopen after reload (OPFS), and whether the canary left the browser.
// Usage: node bench/run-1gb.mjs <bench.csv from gen-csv.mjs> [baseURL=http://localhost:3211]
import { chromium } from "@playwright/test";
import { statSync } from "node:fs";

const [file, base = "http://localhost:3211"] = process.argv.slice(2);
if (!file) {
  console.error("usage: run-1gb.mjs <file.csv> [baseURL]");
  process.exit(1);
}
const CANARY = "TRUEFIELD_CANARY_7f3e";
const out = { file, bytes: statSync(file).size };
const browser = await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const leaks = [];
page.on("request", (r) => {
  const body = r.postDataBuffer();
  if (body && body.includes(CANARY)) leaks.push(r.url());
  if (!r.url().startsWith(new URL(base).origin) && !/^(data|blob):/.test(r.url())) leaks.push(`foreign: ${r.url()}`);
});

const t = () => performance.now();
await page.goto(`${base}/projects`);
await page.getByRole("button", { name: /New project/ }).first().click();
await page.locator("#project-name").fill("1 GB benchmark");
await page.getByRole("button", { name: "Create project" }).click();
await page.waitForURL(/\/p\//);
await page.getByRole("button", { name: "Add data" }).first().click();

// Long tasks on the main thread while the file imports (the UI must stay responsive).
await page.evaluate(() => {
  globalThis.__long = [];
  new PerformanceObserver((l) => l.getEntries().forEach((e) => globalThis.__long.push(e.duration))).observe({ type: "longtask", buffered: false });
});
let t0 = t();
await page.locator('input[type="file"]').setInputFiles(file);
await page.getByRole("button", { name: "Import" }).waitFor();
await page.waitForFunction(() => !document.querySelector("button[disabled]")?.textContent?.includes("Import"), null, { timeout: 120_000 }).catch(() => {});
await page.getByRole("button", { name: "Import" }).click({ timeout: 120_000 });
out.previewMs = Math.round(t() - t0);
t0 = t();
await page.getByText("10,000,000").first().waitFor({ timeout: 900_000 });
out.importToProfileMs = Math.round(t() - t0);
const long = await page.evaluate(() => globalThis.__long);
out.longTasks = { count: long.length, maxMs: Math.round(Math.max(0, ...long)), over200ms: long.filter((d) => d > 200).length };

// Responsiveness probe: how long a click takes to paint while idle on the profile.
const engine = (sql) => page.evaluate(async (q) => {
  const s = performance.now();
  const r = await globalThis.__truefieldEngine.query(q);
  return { ms: Math.round(performance.now() - s), rows: r.rows.length, first: r.rows[0] };
}, sql);
const table = (await engine("SELECT table_name FROM duckdb_tables() WHERE starts_with(table_name, 'src_')")).first[0];
out.deepPage = await engine(`SELECT * FROM "${table}" LIMIT 200 OFFSET 9999800`);
out.aggregate = await engine(`SELECT category, count(*), avg(TRY_CAST(value AS INTEGER)) FROM "${table}" GROUP BY ALL ORDER BY 1`);
out.distinct = await engine(`SELECT count(DISTINCT id), count(*) - count(value) AS blanks FROM "${table}"`);

// Deep grid page through the UI.
await page.getByRole("tab", { name: /Rows/ }).click();
await page.getByRole("grid").waitFor();
t0 = t();
await page.getByLabel("Go to row").fill("10000000");
await page.getByLabel("Go to row").press("Enter");
await page.getByText("09999999").first().waitFor({ timeout: 60_000 });
out.gridLastRowMs = Math.round(t() - t0);

// Reopen: the data persisted in OPFS, so no re-import.
t0 = t();
await page.reload();
await page.getByText("10,000,000").first().waitFor({ timeout: 120_000 });
out.reopenMs = Math.round(t() - t0);
out.storage = await page.evaluate(async () => {
  const e = await navigator.storage.estimate();
  return { usageMB: Math.round(e.usage / 1e6), quotaMB: Math.round(e.quota / 1e6), persisted: await navigator.storage.persisted() };
});
out.leaks = leaks;
console.log(JSON.stringify(out, null, 1));
await browser.close();
