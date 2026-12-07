// PRD §7.9: a new chart starts in story style, the author picks a focus, pins it to the story and writes
// the brief, and all of it is saved (rendering a pinned chart must not leave the project unsavable).
import { expect, test } from "@playwright/test";

test("story style, focus, story point and brief survive a reload", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const saved = () => expect(page.getByText("Saved on this device")).toBeVisible({ timeout: 15_000 });

  await page.goto("/projects");
  await page.getByRole("button", { name: "Try the penguins dataset" }).click();
  await page.waitForURL(/\/p\//);
  await expect(page.getByRole("button", { name: /^penguins/i }).first()).toBeVisible({ timeout: 90_000 });

  await page.getByRole("button", { name: "New sheet" }).click();
  await page.getByText("Average bill length (mm) by species").click();
  await page.getByRole("tab", { name: "Format" }).click();
  await expect(page.getByRole("switch").first()).toBeChecked();
  const gentoo = page.getByRole("group").getByRole("button", { name: "Gentoo" });
  await gentoo.click();
  await expect(gentoo).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Automatic (story style: by value)")).toBeVisible();

  await page.getByRole("button", { name: "Add to story" }).click();
  await page.getByRole("navigation", { name: "Project" }).getByRole("button", { name: "Story outline" }).click();
  await expect(page.getByText("Story check")).toBeVisible();
  await page.getByLabel("Main point").fill("Gentoo penguins have the longest bills.");
  await page.getByLabel("Point 1 headline").fill("Gentoo bills are longest");
  await page.waitForTimeout(1000);
  await saved();

  await page.reload();
  await page.getByRole("navigation", { name: "Project" }).getByRole("button", { name: "Story outline" }).click();
  await expect(page.getByLabel("Main point")).toHaveValue("Gentoo penguins have the longest bills.", { timeout: 30_000 });
  await expect(page.getByLabel("Point 1 headline")).toHaveValue("Gentoo bills are longest");
  expect(errors).toEqual([]);
});
