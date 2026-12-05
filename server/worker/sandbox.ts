// Trusted side of the sandbox. Spawns a fresh child per query with no credentials,
// enforces the deadline and output size from outside DuckDB. Decision D9/D11.
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import type { QueryResult } from "@/lib/engine/result";

export interface SandboxLimits {
  memoryMb: number;
  threads: number;
  maxRows: number;
  tempMb: number;
  deadlineMs: number;
  maxOutputBytes: number;
}

export const DEFAULT_LIMITS: SandboxLimits = {
  memoryMb: 1024,
  threads: 2,
  maxRows: 10_000,
  tempMb: 2048,
  deadlineMs: 90_000,
  // Below the 4.5 MB response limit of a hosted web function, which relays the result.
  maxOutputBytes: 4_000_000,
};

export type SandboxResult =
  | ({ ok: true; truncated: boolean; diagnostics: { envKeys: number }; rowCount?: number } & QueryResult)
  | { ok: false; kind: "refused" | "error" | "timeout" | "too_large" | "crashed"; reason: string };

export interface SandboxJob {
  jobDir: string;
  /** query (default): read-only, in-memory, returns rows. ingest: parse a file in the job dir into `database`. */
  mode?: "query" | "ingest";
  /** ingest: DuckDB file inside the job dir to create. */
  database?: string;
  /** Extensions to load before lockdown (e.g. excel for XLSX), from `extensionDir`. */
  load?: string[];
  extensionDir?: string;
  attach: Record<string, string>;
  prelude: string[];
  sql: string;
  untrusted: boolean;
  limits?: Partial<SandboxLimits>;
}

// Resolved at call time: bundled server code has no import.meta.dirname. The child runs from source
// with Node's type stripping, so the worker host needs the repository (not just the Next bundle).
const childPath = () => process.env.ARTHUR_SANDBOX_CHILD ?? path.resolve(process.cwd(), "server/worker/sandbox-child.ts");

export function runSandboxed(job: SandboxJob): Promise<SandboxResult> {
  const limits = { ...DEFAULT_LIMITS, ...job.limits };
  for (const f of [...Object.values(job.attach), ...(job.database ? [job.database] : [])]) {
    const rel = path.relative(job.jobDir, f);
    if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("Attached files must live inside the job directory");
  }
  mkdirSync(path.join(job.jobDir, "tmp"), { recursive: true });
  // On Linux the wrapper is gVisor/cgroups, e.g. SANDBOX_WRAPPER="runsc --network=none do".
  const wrapper = process.env.SANDBOX_WRAPPER?.split(" ").filter(Boolean) ?? [];
  // A production worker never runs untrusted SQL or files without the OS boundary (D9, D11).
  if (!wrapper.length && requiresWrapper()) {
    return Promise.resolve({ ok: false, kind: "error", reason: "The analysis sandbox isn't configured on this server, so the query was not run." });
  }
  const cmd = [...wrapper, process.execPath, `--max-old-space-size=${Math.max(256, Math.round(limits.memoryMb / 2))}`, childPath()];
  return new Promise((resolve) => {
    const child = spawn(cmd[0]!, cmd.slice(1), {
      cwd: job.jobDir,
      env: {} as NodeJS.ProcessEnv, // no credentials, no config, nothing inherited
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    let bytes = 0;
    let settled = false;
    const done = (r: SandboxResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill("SIGKILL");
      rmSync(path.join(job.jobDir, "tmp"), { recursive: true, force: true });
      resolve(r);
    };
    const timer = setTimeout(() => done({ ok: false, kind: "timeout", reason: `The query took longer than ${Math.round(limits.deadlineMs / 1000)} seconds and was stopped.` }), limits.deadlineMs);
    child.stdout.on("data", (d: Buffer) => {
      bytes += d.length;
      if (bytes > limits.maxOutputBytes) return done({ ok: false, kind: "too_large", reason: "The result is too large. Add a filter or summarize it." });
      out += d.toString("utf8");
    });
    child.on("exit", (code) => {
      if (settled) return;
      try {
        done(JSON.parse(out) as SandboxResult);
      } catch {
        done({ ok: false, kind: "crashed", reason: `The query engine stopped unexpectedly (exit ${code}). It may have run out of memory.` });
      }
    });
    child.stdin.end(JSON.stringify({ mode: job.mode ?? "query", database: job.database, load: job.load ?? [], extensionDir: job.extensionDir, attach: job.attach, prelude: job.prelude, sql: job.sql, untrusted: job.untrusted, limits }));
  });
}

/** Production (or an explicit flag) refuses to run the sandbox as a plain child process. */
export function requiresWrapper(): boolean {
  if (process.env.ARTHUR_ALLOW_UNWRAPPED_SANDBOX === "1") return false;
  return process.env.NODE_ENV === "production" || process.env.ARTHUR_REQUIRE_SANDBOX_WRAPPER === "1";
}
