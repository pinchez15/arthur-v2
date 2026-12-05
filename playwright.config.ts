import { defineConfig } from "@playwright/test";

// End-to-end checks against a running production build (pnpm build && pnpm start --port 3211).
// Uses the system Chrome; no browser download.
export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  workers: 1,
  use: { channel: "chrome", baseURL: process.env.E2E_BASE ?? "http://localhost:3211", viewport: { width: 1440, height: 900 } },
});
