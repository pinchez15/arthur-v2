// PRD §7.1: a source whose browser copy is gone is relinked by picking the file again. A file that
// doesn't match the original's columns is refused and changes nothing; the right file reconnects.
import path from "node:path";
import { expect, test } from "@playwright/test";

const samples = path.resolve(import.meta.dirname, "../public/samples");

test("relink refuses a mismatched file, then reconnects the original", async ({ page }) => {
  await page.goto("/projects");
  await page.getByRole("button", { name: "Try the penguins dataset" }).click();
  await page.waitForURL(/\/p\//);
  // The sample is imported once its dataset is listed (the description also says "344 penguins").
  await expect(page.getByRole("button", { name: /^penguins/i }).first()).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText("344").first()).toBeVisible({ timeout: 60_000 });
  await page.waitForFunction(() => !!(globalThis as unknown as { __truefieldEngine?: unknown }).__truefieldEngine, null, { timeout: 60_000 });
  await page.waitForTimeout(1500); // let the manifest save settle

  // Simulate cleared site data for this source: drop its table, then reopen the project.
  await page.evaluate(async () => {
    const e = (globalThis as unknown as { __truefieldEngine: { query(s: string): Promise<{ rows: unknown[][] }>; dropTable(t: string): Promise<void> } }).__truefieldEngine;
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
  // Exactly one table backs the source: the old one went after the manifest switched.
  expect(await srcTables(page)).toHaveLength(1);
});

const srcTables = async (page: import("@playwright/test").Page) => {
  await page.waitForFunction(() => !!(globalThis as unknown as { __truefieldEngine?: unknown }).__truefieldEngine);
  return page.evaluate(async () => {
    const e = (globalThis as unknown as { __truefieldEngine: { query(s: string): Promise<{ rows: unknown[][] }> } }).__truefieldEngine;
    return (await e.query("SELECT table_name FROM duckdb_tables() WHERE NOT temporary AND starts_with(table_name, 'src_') ORDER BY 1")).rows.map((r) => String(r[0]));
  });
};

test("a crash between importing a relinked file and saving the project keeps the saved data", async ({ page }) => {
  await page.goto("/projects");
  await page.getByRole("button", { name: "Try the penguins dataset" }).click();
  await page.waitForURL(/\/p\//);
  // The sample is imported once its dataset is listed (the description also says "344 penguins").
  await expect(page.getByRole("button", { name: /^penguins/i }).first()).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText("344").first()).toBeVisible({ timeout: 60_000 });
  await page.waitForFunction(() => !!(globalThis as unknown as { __truefieldEngine?: unknown }).__truefieldEngine, null, { timeout: 60_000 });
  await page.waitForTimeout(1500);
  const [live] = await srcTables(page);
  expect(live).toBeTruthy();
  // A relink's new table, checkpointed, with the manifest save never reached: then the tab dies.
  await page.evaluate(async (t) => {
    const e = (globalThis as unknown as { __truefieldEngine: { query(s: string): Promise<unknown> } }).__truefieldEngine;
    await e.query(`CREATE TABLE "${t}_v2_dead" AS SELECT * FROM "${t}" LIMIT 5`);
    await e.query("CHECKPOINT project");
  }, live!);
  await page.reload();
  await expect(page.getByText("Local · On this device")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: /^penguins/i }).first().click();
  // The saved manifest still names the original table, with all its rows; the orphan is gone.
  await expect(page.getByText("344").first()).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => srcTables(page)).toEqual([live]);
});

test("relinking a different file with the same columns asks first", async ({ page }, info) => {
  const fs = await import("node:fs");
  const changed = info.outputPath("penguins.csv");
  const lines = fs.readFileSync(path.join(samples, "penguins.csv"), "utf8").trimEnd().split("\n");
  fs.writeFileSync(changed, lines.slice(0, -10).join("\n") + "\n");

  await page.goto("/projects");
  await page.getByRole("button", { name: "Try the penguins dataset" }).click();
  await page.waitForURL(/\/p\//);
  // The sample is imported once its dataset is listed (the description also says "344 penguins").
  await expect(page.getByRole("button", { name: /^penguins/i }).first()).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText("344").first()).toBeVisible({ timeout: 60_000 });
  await page.waitForFunction(() => !!(globalThis as unknown as { __truefieldEngine?: unknown }).__truefieldEngine, null, { timeout: 60_000 });
  await page.waitForTimeout(1500);
  await page.evaluate(async () => {
    const e = (globalThis as unknown as { __truefieldEngine: { query(s: string): Promise<{ rows: unknown[][] }>; dropTable(t: string): Promise<void> } }).__truefieldEngine;
    const t = await e.query("SELECT table_name FROM duckdb_tables() WHERE starts_with(table_name, 'src_')");
    for (const [name] of t.rows) await e.dropTable(String(name));
  });
  await page.reload();
  await expect(page.getByText("Needs relinking")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: /penguins Missing/i }).click();
  await page.getByRole("button", { name: "Find the file" }).click();
  await page.locator('input[type="file"]').setInputFiles(changed);
  await page.getByRole("button", { name: "Relink" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/aren.t the same as penguins.csv/)).toBeVisible({ timeout: 30_000 });
  // Backing out changes nothing.
  await dialog.getByRole("button", { name: "Choose another file" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(() => srcTables(page)).toEqual([]);
  // Confirming adopts it.
  await page.getByRole("button", { name: "Relink" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Use this file" }).click();
  await expect(page.getByText("334").first()).toBeVisible({ timeout: 30_000 });
});
