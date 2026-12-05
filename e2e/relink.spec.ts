// PRD §7.1: a source whose browser copy is gone is relinked by picking the file again. A file that
// doesn't match the original's columns is refused and changes nothing; the right file reconnects.
import path from "node:path";
import { expect, test } from "@playwright/test";

const samples = path.resolve(import.meta.dirname, "../public/samples");

test("relink refuses a mismatched file, then reconnects the original", async ({ page }) => {
  await page.goto("/projects");
  await page.getByRole("button", { name: "Try the penguins dataset" }).click();
  await page.waitForURL(/\/p\//);
  await expect(page.getByText("344").first()).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500); // let the manifest save settle

  // Simulate cleared site data for this source: drop its table, then reopen the project.
  await page.evaluate(async () => {
    const e = (globalThis as unknown as { __arthurEngine: { query(s: string): Promise<{ rows: unknown[][] }>; dropTable(t: string): Promise<void> } }).__arthurEngine;
    const t = await e.query("SELECT table_name FROM duckdb_tables() WHERE starts_with(table_name, 'src_')");
    for (const [name] of t.rows) await e.dropTable(String(name));
  });
  await page.reload();
  // The workspace checks every source against the browser's database before it settles.
  await expect(page.getByText("Needs relinking")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: /penguins Missing/i }).click();
  await expect(page.getByText("needs to be found again")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Find the file" }).click();

  // The wrong file: different columns. Nothing is replaced and the source stays missing.
  await page.locator('input[type="file"]').setInputFiles(path.join(samples, "majors.csv"));
  await page.getByRole("button", { name: "Relink" }).click();
  await expect(page.getByText(/doesn.t match the original, so nothing was replaced/)).toBeVisible({ timeout: 30_000 });

  // The right file reconnects, and the data is back.
  await page.getByRole("button", { name: "Choose another file" }).click();
  await page.locator('input[type="file"]').setInputFiles(path.join(samples, "penguins.csv"));
  await expect(page.getByRole("button", { name: "Relink" })).toBeEnabled({ timeout: 30_000 });
  await page.getByRole("button", { name: "Relink" }).click();
  await expect(page.getByText(/Relinked .*the same file as before/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("344").first()).toBeVisible({ timeout: 30_000 });

  // And it survives a reload (the replacement was checkpointed to OPFS).
  await page.reload();
  await page.getByRole("button", { name: /penguins/i }).first().click();
  await expect(page.getByText("needs to be found again")).toHaveCount(0);
  await expect(page.getByText("344").first()).toBeVisible({ timeout: 30_000 });
});
