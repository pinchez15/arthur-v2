// Full local-mode flow with screenshots. Usage: node spikes/flow.mjs <base> <outDir>
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
const base = process.argv[2] ?? "http://localhost:3211";
const out = process.argv[3] ?? "/private/tmp/claude-501/s/972723630982/scratchpad/flow";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 300)));
page.on("pageerror", (e) => errors.push("PAGEERROR " + e.message.slice(0, 300)));
page.on("response", (r) => r.status() >= 400 && errors.push(`HTTP ${r.status()} ${r.url()}`));
const shot = async (n) => {
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/${n}.png` });
  console.log("shot", n);
};
try {
  await page.goto(`${base}/projects?sample=penguins`);
  await page.waitForURL(/\/p\//, { timeout: 30000 });
  await page.getByText("Things to check").waitFor({ timeout: 60000 });
  await page.waitForTimeout(3000);
  await shot("10-profile");
  await page.getByRole("tab", { name: /Rows/ }).click();
  await page.waitForTimeout(1500);
  await shot("11-rows");
  await page.getByRole("tab", { name: /Prepare/ }).click();
  await shot("12-prepare");
  await page.getByRole("button", { name: /Filter rows/ }).click();
  await shot("13-prepare-form");
  await page.getByRole("button", { name: /Chart this/ }).click();
  await page.getByText("Suggested starting points").waitFor({ timeout: 20000 });
  await shot("20-sheet-empty");
  await page.getByRole("button", { name: /Average bill_length_mm by species/ }).click();
  await page.waitForTimeout(2500);
  await shot("21-sheet-bar");
  await page.getByRole("radio", { name: "Box plot" }).click();
  await page.waitForTimeout(2000);
  await shot("22-sheet-box");
  await page.getByRole("button", { name: /Add to story/ }).click();
  await page.getByRole("button", { name: /Story outline/ }).click();
  await page.waitForTimeout(2000);
  await shot("30-story");
  await page.getByRole("button", { name: /^Export$/ }).first().click();
  await shot("40-export");
  await page.getByRole("link", { name: "All projects" }).click();
  await page.waitForTimeout(1500);
  await shot("01-projects");
} catch (e) {
  console.log("FAILED", e.message.split("\n")[0]);
  await page.screenshot({ path: `${out}/zz-fail.png` });
}
console.log(errors.slice(0, 30).join("\n"));
await browser.close();
