import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
const sqls = JSON.parse(readFileSync("/private/tmp/claude-501/s/972723630982/scratchpad/sql.json", "utf8"));
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
await page.goto("http://localhost:3211/projects?sample=penguins");
await page.waitForURL(/\/p\//);
await page.getByText("Things to check").waitFor({ timeout: 60000 });
await page.waitForTimeout(8000);
console.log(JSON.stringify(await page.evaluate(async (sqls) => {
  const e = globalThis.__arthurEngine;
  const tn = (await e.query("SELECT table_name FROM duckdb_tables()")).rows[0][0];
  const out = {};
  for (const [k, s] of Object.entries(sqls)) { const q = s.replaceAll('"TBL"', tn); const t0 = performance.now(); try { const r = await e.query(q); out[k] = [Math.round(performance.now() - t0), r.rows.length]; } catch (x) { out[k] = ["ERR", x.message.slice(0, 300)]; } }
  return out;
}, sqls)));
await browser.close();
