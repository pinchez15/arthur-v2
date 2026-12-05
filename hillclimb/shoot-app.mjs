#!/usr/bin/env node
// Builds real app state in a fresh browser and screenshots each primary screen for the UI judge.
// Usage: node hillclimb/shoot-app.mjs <slug> <round> [baseUrl] [--size=1440x900]
// Writes hillclimb/issues/<slug>/shots-<round>/<screen>-<W>x<H>.png
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";

const [slug, round, baseArg] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!slug || !round) throw new Error("usage: shoot-app.mjs <slug> <round> [baseUrl]");
const base = baseArg ?? "http://localhost:3211";
const sizeArg = process.argv.find((a) => a.startsWith("--size="))?.slice(7) ?? "1440x900";
const [W, H] = sizeArg.split("x").map(Number);
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");
const out = path.resolve(import.meta.dirname, "issues", slug, `shots-${round}`);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, reducedMotion: "reduce" });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(60000);
const settle = (ms = 900) => page.waitForTimeout(ms);
const shot = async (name) => {
  if (only && !only.includes(name)) return;
  await settle();
  await page.screenshot({ path: path.join(out, `${name}-${W}x${H}.png`) });
  console.log(`shot ${name}`);
};
const nav = (name) => page.getByRole("navigation", { name: "Project" }).getByRole("button", { name });

try {
  await page.goto(`${base}/`);
  await shot("landing");
  await page.goto(`${base}/projects`);
  await page.getByText("Start your first project.").waitFor({ timeout: 30000 });
  await shot("projects-empty");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByLabel("Name").fill("STAT 101 · Lab 3");
  await shot("new-project");
  await page.getByRole("switch", { name: "Assignment mode" }).click();
  await page.getByRole("button", { name: "Create project" }).click();
  await page.getByText("Add data to begin.").waitFor({ timeout: 30000 });
  await shot("workspace-first-run");

  // Import the messy survey through the real file picker path.
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Choose a file" }).click()]);
  await chooser.setFiles(path.resolve(import.meta.dirname, "../public/samples/course_survey.csv"));
  await page.getByText("Check each column").waitFor({ timeout: 30000 });
  await shot("import-preview");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByText("Things to check").waitFor({ timeout: 60000 });
  await settle(2500);
  await shot("profile");

  await page.getByRole("tab", { name: /Rows/ }).click();
  await settle(2000);
  await shot("rows");

  await page.getByRole("tab", { name: /Prepare/ }).click();
  await page.getByRole("button", { name: /Merge similar values/ }).click();
  await page.getByText("Tick the groups").waitFor();
  await settle(2500);
  const boxes = page.getByRole("checkbox", { name: /^Merge / });
  for (let i = 0; i < Math.min(2, await boxes.count()); i++) await boxes.nth(i).click();
  await settle(2500);
  await shot("prepare-preview");
  await page.getByRole("button", { name: "Apply step" }).click();
  await settle(1200);
  await shot("prepare-steps");

  await page.getByRole("button", { name: /Chart this/ }).click();
  await page.getByText("Suggested starting points").waitFor({ timeout: 20000 });
  await settle(1500);
  await shot("sheet-start");
  await page.getByRole("button", { name: /^Average .* by major/ }).first().click();
  await settle(3000);
  await shot("sheet-bar");
  await page.getByRole("radio", { name: "Box plot" }).click();
  await settle(3000);
  await page.locator("#ws-notes").fill("Median study hours range from about 7 to 11 across majors, but some groups are small, so I wouldn't rank majors from this alone.");
  await shot("sheet-box");
  await page.getByRole("button", { name: /Add to story/ }).click();
  await nav(/Story outline/).click();
  await settle(2500);
  await shot("story");
  await nav(/^Export$/).click();
  await page.locator('img[alt^="Preview of the exported image"]').waitFor({ timeout: 30000 }).catch(() => console.log("export preview did not render"));
  await settle(500);
  await shot("export");
  await nav(/Overview/).click();
  await shot("overview");
  await page.getByRole("link", { name: "All projects" }).click();
  await page.getByRole("heading", { name: "Projects." }).waitFor();
  await shot("projects");
} catch (e) {
  console.log("FAILED", String(e).split("\n")[0]);
  await page.screenshot({ path: path.join(out, `zz-failure-${W}x${H}.png`) });
  process.exitCode = 1;
}
if (errors.length) console.log("page errors:\n" + errors.join("\n"));
await browser.close();
