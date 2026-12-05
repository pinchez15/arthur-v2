import { chromium } from "@playwright/test";
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
await page.goto("http://localhost:3211/projects?sample=penguins");
await page.waitForURL(/\/p\//);
await page.getByText("Things to check").waitFor({ timeout: 60000 });
await page.waitForTimeout(6000);
const r = await page.evaluate(async () => {
  const e = globalThis.__arthurEngine;
  const t = async (sql) => { const t0 = performance.now(); try { const r = await e.query(sql); return [Math.round(performance.now() - t0), r.rows.length, JSON.stringify(r.rows[0])]; } catch (x) { return [Math.round(performance.now() - t0), "ERR " + x.message.slice(0, 200)]; } };
  const tables = await e.query("SELECT table_name, temporary FROM duckdb_tables()");
  const tn = tables.rows[0][0];
  return {
    tables: tables.rows,
    one: await t("SELECT 1"),
    count: await t(`SELECT count(*) FROM ${tn}`),
    hist: await t(`WITH s AS (SELECT body_mass_g::DOUBLE AS v FROM ${tn} WHERE body_mass_g IS NOT NULL), b AS (SELECT min(v) lo, max(v) hi FROM s) SELECT least(19, floor((v - lo) / nullif(hi - lo, 0) * 20))::INT AS bin, count(*) AS n FROM s, b GROUP BY 1 ORDER BY 1`),
    median: await t(`SELECT species, median(bill_length_mm), quantile_cont(bill_length_mm, 0.25) FROM ${tn} GROUP BY 1`),
    settings: (await e.query("SELECT current_setting('threads'), current_setting('memory_limit')")).rows,
  };
});
console.log(JSON.stringify(r, null, 1));
await browser.close();
