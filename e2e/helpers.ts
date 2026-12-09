// Shared steps for the server-mode end-to-end tests.
import path from "node:path";
import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";

const envFile = path.resolve(import.meta.dirname, "../.env.e2e.local");
const fromFile = (() => {
  try {
    return Object.fromEntries(readFileSync(envFile, "utf8").split("\n").filter(Boolean).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  } catch {
    return {} as Record<string, string>;
  }
})();
export const email = process.env.E2E_CLERK_EMAIL ?? fromFile.E2E_CLERK_EMAIL;
export const password = process.env.E2E_CLERK_PASSWORD ?? fromFile.E2E_CLERK_PASSWORD;
export const samples = path.resolve(import.meta.dirname, "../public/samples");
export async function signIn(page: Page) {
  await page.goto("/projects");
  await page.getByRole("button", { name: "Sign in for server projects" }).click();
  await page.getByLabel(/email/i).first().fill(email!);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel(/password/i).first().fill(password!);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  // A new device may be asked for an email code; +clerk_test addresses accept 424242.
  const code = page.getByRole("textbox", { name: /verification code/i });
  await Promise.race([page.waitForURL((u: URL) => u.pathname === "/projects", { timeout: 30_000 }), code.waitFor({ timeout: 30_000 })]);
  // Clerk sometimes asks before it has sent the code; resend and enter it again until it takes.
  for (let attempt = 0; attempt < 4 && (await code.isVisible()); attempt++) {
    if (attempt > 0) {
      const resend = page.getByRole("button", { name: /Resend/ });
      await resend.waitFor({ timeout: 5000 }).catch(() => {});
      await expect(resend).toBeEnabled({ timeout: 65_000 }).catch(() => {});
      await resend.click().catch(() => {});
      await page.waitForTimeout(1500);
    }
    await code.fill("");
    await code.click();
    await page.keyboard.type("424242");
    await page.waitForURL((u: URL) => u.pathname === "/projects", { timeout: 10_000 }).catch(() => {});
  }
  await page.waitForURL((u: URL) => u.pathname === "/projects", { timeout: 30_000 });
}


export async function newServerProject(page: Page, name: string) {
  await page.getByRole("button", { name: /new project|start a project|create a project/i }).first().click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Name" }).fill(name);
  await page.getByRole("radio", { name: /On Truefield.s servers/ }).click();
  await page.getByRole("button", { name: "Create project" }).click();
  await page.waitForURL(/\/p\//);
}

export async function deleteProject(page: Page, name: string) {
  await page.goto("/projects");
  await page.getByRole("button", { name: `Actions for ${name}` }).click();
  await page.getByRole("menuitem", { name: "Delete project" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Delete/ }).click();
}
