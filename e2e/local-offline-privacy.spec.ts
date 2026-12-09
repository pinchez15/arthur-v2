// PRD §7.1: a local project never uploads its data, and reopens offline once opened on this device.
import { expect, test } from "@playwright/test";

test("local project: no data leaves the browser, and it reopens offline", async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const requests: { url: string; method: string; bytes: number }[] = [];
  page.on("request", (r) => requests.push({ url: r.url(), method: r.method(), bytes: r.postDataBuffer()?.length ?? 0 }));

  await page.goto("/projects");
  await page.evaluate(() => navigator.serviceWorker.ready);
  // Reload once so this page is controlled by the service worker from the start.
  await page.reload();

  await page.getByRole("button", { name: "Try the penguins dataset" }).click();
  await page.waitForURL(/\/p\//);
  // The sample is imported once its dataset is listed (the description also says "344 penguins").
  await expect(page.getByRole("button", { name: /^penguins/i }).first()).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText("344").first()).toBeVisible({ timeout: 60_000 });
  const projectUrl = page.url();
  await page.waitForTimeout(1500); // let the manifest save settle
  // The engine is cached as the page loads it (a 36 MB file); offline reopening needs it stored.
  await page.waitForFunction(async () => !!(await (await caches.open("truefield-v4-assets")).match("/duckdb/duckdb-eh.wasm")), null, { timeout: 60_000, polling: 500 });

  // Privacy: nothing went to another origin, and nothing was sent with a body large enough to carry data.
  const foreign = requests.filter((r) => !r.url.startsWith(origin) && !r.url.startsWith("data:") && !r.url.startsWith("blob:"));
  expect(foreign, "requests to other origins").toEqual([]);
  const sent = requests.filter((r) => r.method !== "GET" && r.bytes > 512);
  expect(sent, "requests carrying a body").toEqual([]);

  // Offline: reload the project page and query the data.
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("Local · On this device")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: /penguins/i }).first().click();
  await expect(page.getByText("344").first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole("tab", { name: /Rows/ }).click();
  await expect(page.getByRole("grid")).toBeVisible();
  await expect(page.locator('[role="gridcell"]').first()).not.toBeEmpty({ timeout: 30_000 });

  // The projects list also works offline.
  await page.goto("/projects");
  await expect(page.getByText("Palmer penguins").first()).toBeVisible();
  await page.goto(projectUrl);
  await expect(page.getByText("Local · On this device")).toBeVisible({ timeout: 30_000 });
  await context.setOffline(false);
});
