// Server mode in a real browser against `next dev` with ARTHUR_DEV_AUTH=1 (decision D7).
// Usage: node spikes/server-flow.mjs [baseUrl] [outDir]
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
const base = process.argv[2] ?? "http://localhost:3210";
const out = process.argv[3] ?? "/private/tmp/claude-501/s/972723630982/scratchpad/server-flow";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(90000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("response", (r) => r.url().includes("/api/") && r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
const shot = (n) => page.screenshot({ path: path.join(out, `${n}.png`) });
try {
  await page.goto(`${base}/dev/sign-in?next=/projects`);
  await page.getByLabel("Name").fill("Server Tester");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL(/\/projects/);
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByLabel("Name").fill("Server survey");
  await page.getByText("On Arthur's servers").click();
  await shot("01-dialog");
  await page.getByRole("button", { name: "Create project" }).click();
  await page.waitForURL(/\/p\//);
  await page.getByText("Choose a file.").waitFor().catch(async () => { await page.getByRole("button", { name: /Add data|Choose a file/ }).first().click(); });
  await page.locator('input[type="file"]').setInputFiles(path.resolve("public/samples/course_survey.csv"));
  await page.getByRole("button", { name: "Review upload" }).waitFor();
  await page.waitForFunction(() => !document.querySelector('button[title="Updating the preview…"]') && [...document.querySelectorAll("button")].some((b) => b.textContent === "Review upload" && !b.disabled));
  await shot("01b-preview");
  console.log("blank markers on:", await page.locator('[aria-pressed="true"]').allTextContents().catch(() => []));
  await page.getByRole("button", { name: "Review upload" }).click();
  await page.getByText("I understand this file will be stored").waitFor();
  await shot("02-consent");
  await page.getByRole("checkbox").first().click();
  await page.getByRole("button", { name: /^Upload / }).click();
  await page.getByText("Things to check").waitFor();
  await page.waitForTimeout(2500);
  await shot("03-profile");
  await page.getByRole("button", { name: /Chart this/ }).click();
  await page.getByText("Suggested starting points").waitFor();
  await page.getByRole("button", { name: /^Average .* by major/ }).first().click();
  await page.waitForTimeout(4000);
  await shot("04-chart");
  console.log("footer:", await page.getByText(/ ms · /).first().textContent().catch(() => "?"));
} catch (e) {
  console.log("FAILED", String(e).split("\n")[0]);
  await shot("zz-failure");
}
console.log(errors.length ? "errors:\n" + errors.join("\n") : "no errors");
await browser.close();
