// PRD §7.2: a 1 GB+ file uploads to a server project, survives an interrupted upload by resuming
// only the missing parts, and is imported on the server. Needs a Clerk test account and
// E2E_LARGE_FILE (a CSV over 1 GB); skipped otherwise.
import path from "node:path";
import { statSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { deleteProject, email, newServerProject, password, signIn } from "./helpers";

const file = process.env.E2E_LARGE_FILE;
test.skip(!email || !password || !file, "Needs a Clerk test account and E2E_LARGE_FILE");
test.setTimeout(45 * 60_000);

const pct = async (page: Page) => Number((await page.getByRole("progressbar").first().getAttribute("aria-valuenow")) ?? 0);

test("an interrupted 1 GB upload resumes and imports on the server", async ({ page }) => {
  expect(statSync(file!).size).toBeGreaterThan(1e9 - 100);
  await signIn(page);
  const name = `E2E large ${Date.now()}`;
  await newServerProject(page, name);
  const projectUrl = page.url();

  const choose = async () => {
    await page.locator('input[type="file"]').setInputFiles(file!);
    await page.getByRole("button", { name: "Review upload" }).click({ timeout: 180_000 });
    await expect(page.getByText("Before you upload")).toBeVisible({ timeout: 180_000 });
    await page.getByRole("checkbox").click();
  };

  // Start, then interrupt part way by leaving the page.
  await choose();
  await page.getByRole("button", { name: /^Upload / }).click();
  await expect.poll(() => pct(page), { timeout: 20 * 60_000, intervals: [2000] }).toBeGreaterThanOrEqual(25);
  const before = await pct(page);
  await page.goto(projectUrl);

  // The same file again: Truefield offers to resume, and starts from what storage already holds.
  await choose();
  const resume = page.getByRole("button", { name: "Resume upload" });
  await expect(resume).toBeVisible();
  await resume.click();
  await expect.poll(() => pct(page), { timeout: 60_000 }).toBeGreaterThanOrEqual(Math.min(before, 25) - 5);

  // Imported on the server: the grid shows the row count.
  await expect(page.getByText(/10,000,000|10000000/).first()).toBeVisible({ timeout: 25 * 60_000 });
  await deleteProject(page, name);
  await expect(page.getByText(name)).toHaveCount(0, { timeout: 30_000 });
});
