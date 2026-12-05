// Server mode end to end against the real services (Clerk, Supabase Postgres and Storage):
// sign in, create a server project, consent and upload, wait for the import, see the rows, then
// delete the project and sign out. Skipped unless a Clerk test account is configured
// (E2E_CLERK_EMAIL / E2E_CLERK_PASSWORD; a +clerk_test address verifies with code 424242).
import path from "node:path";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const envFile = path.resolve(import.meta.dirname, "../.env.e2e.local");
const fromFile = (() => {
  try {
    return Object.fromEntries(readFileSync(envFile, "utf8").split("\n").filter(Boolean).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  } catch {
    return {} as Record<string, string>;
  }
})();
const email = process.env.E2E_CLERK_EMAIL ?? fromFile.E2E_CLERK_EMAIL;
const password = process.env.E2E_CLERK_PASSWORD ?? fromFile.E2E_CLERK_PASSWORD;
const samples = path.resolve(import.meta.dirname, "../public/samples");

async function signIn(page: Page) {
  await page.goto("/projects");
  await page.getByRole("button", { name: "Sign in for server projects" }).click();
  await page.getByLabel(/email/i).first().fill(email!);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel(/password/i).first().fill(password!);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  // A new device may be asked for an email code; +clerk_test addresses accept 424242.
  const code = page.getByRole("textbox", { name: /verification code/i });
  await Promise.race([page.waitForURL(/localhost:\d+\/projects/, { timeout: 30_000 }), code.waitFor({ timeout: 30_000 })]);
  if (await code.isVisible()) {
    await code.click();
    await page.keyboard.type("424242");
  }
  await page.waitForURL(/localhost:\d+\/projects/, { timeout: 30_000 });
}

test.skip(!email || !password, "No Clerk test account configured");

test.setTimeout(240_000);

test("a signed-in user uploads to a server project, sees the rows, deletes it and signs out", async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible({ timeout: 30_000 });

  // A server project.
  const name = `E2E server ${Date.now()}`;
  const empty = page.getByRole("button", { name: /new project|start a project|create a project/i }).first();
  await empty.click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Name" }).fill(name);
  await page.getByRole("radio", { name: /On Arthur.s servers/ }).click();
  await page.getByRole("button", { name: "Create project" }).click();
  await page.waitForURL(/\/p\//);

  // Preview in the browser, then the consent step names destination, size and retention.
  await page.locator('input[type="file"]').setInputFiles(path.join(samples, "course_survey.csv"));
  await page.getByRole("button", { name: "Review upload" }).click();
  await expect(page.getByText("Before you upload")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Supabase/)).toBeVisible();
  const upload = page.getByRole("button", { name: /^Upload / });
  await expect(upload).toBeDisabled();
  await page.getByRole("checkbox").click();
  await upload.click();

  // The import runs on the server; the grid then shows the stored rows.
  await expect(page.getByText("252").first()).toBeVisible({ timeout: 120_000 });

  // A server query through the engine.
  const r = await page.evaluate(async () => {
    const id = location.pathname.split("/").pop()!;
    const p = await (await fetch(`/api/projects/${id}`)).json();
    const table = p.project.sources[0].table;
    const res = await fetch(`/api/projects/${id}/query`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sql: `SELECT count(*) AS n FROM ${table}` }) });
    return { status: res.status, body: await res.json() };
  });
  expect(r.status).toBe(200);
  expect(r.body.rows[0][0]).toBe(252);

  // Clerk's session token lasts a minute; the browser client keeps it fresh, so the user stays signed in.
  await page.waitForTimeout(75_000);
  const later = await page.evaluate(async () => (await fetch(`/api/projects/${location.pathname.split("/").pop()}`)).status);
  expect(later).toBe(200);

  // Delete it from the projects page.
  await page.goto("/projects");
  await page.getByRole("button", { name: `Actions for ${name}` }).click();
  await page.getByRole("menuitem", { name: "Delete project" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Delete/ }).click();
  await expect(page.getByText(name)).toHaveCount(0, { timeout: 30_000 });

  // Sign out ends the Clerk session.
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/projects/, { timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Sign in for server projects" })).toBeVisible({ timeout: 30_000 });
});
