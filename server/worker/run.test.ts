// The worker runs under Node's strip-only TypeScript (no build step). This catches any import of
// syntax Node can't strip (enums, parameter properties, namespaces) before it reaches a deploy.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";

describe("worker entry point", () => {
  it("loads under plain Node with every import resolved", () => {
    const r = spawnSync(process.execPath, ["--import", "./scripts/ts-register.mjs", "server/worker/run.ts", "--check"], {
      env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? "postgres://postgres@localhost:54329/arthur_test" },
      encoding: "utf8",
      timeout: 60_000,
    });
    expect(r.stderr).not.toMatch(/ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX|ERR_MODULE_NOT_FOUND/);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("[worker] ok");
  });
});
