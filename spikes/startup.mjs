// Times workspace startup (navigation → engine ready) on a revisit. Run natively, never under `timeout`.
import { chromium } from "@playwright/test";
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
page.on("console", (m) => /Rosetta/.test(m.text()) && console.log("ROSETTA!", m.text()));
await page.goto("http://localhost:3211/projects?sample=penguins");
await page.waitForURL(/\/p\//);
await page.waitForFunction(() => !!globalThis.__arthurEngine, null, { timeout: 90000 });
const url = page.url().split("?")[0];
for (let i = 0; i < 2; i++) {
  const t0 = Date.now();
  await page.goto(url);
  await page.waitForFunction(() => !!globalThis.__arthurEngine, null, { timeout: 90000 });
  console.log(`revisit ${i + 1}: engine ready in ${Date.now() - t0} ms`);
}
await browser.close();
