// Trusted side of the sandbox. Spawns a fresh child per query with no credentials,
// enforces the deadline and output size from outside DuckDB. Decision D9/D11.
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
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
  | { ok: false; kind: "refused" | "error" | "timeout" | "too_large" | "crashed" | "killed"; reason: string };

export interface SandboxJob {
  jobDir: string;
  /** query (default): read-only, in-memory, returns rows. ingest: parse a file in the job dir into `database`. */
  mode?: "query" | "ingest" | "export";
  exportFormat?: "csv" | "parquet";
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
  /** Stops the job (and its whole process tree), e.g. when the worker loses the job's lease. */
  signal?: AbortSignal;
  /** The OS wrapper command; defaults to SANDBOX_WRAPPER (the boundary check passes its own). */
  wrapper?: string;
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
  const wrapper = (job.wrapper ?? process.env.SANDBOX_WRAPPER ?? "").split(" ").filter(Boolean);
  // A production worker never runs untrusted SQL or files without the OS boundary (D9, D11).
  if (!wrapper.length && requiresWrapper()) {
    return Promise.resolve({ ok: false, kind: "error", reason: "The analysis sandbox isn't configured on this server, so the query was not run." });
  }
  const cmd = [...wrapper, process.execPath, `--max-old-space-size=${Math.max(256, Math.round(limits.memoryMb / 2))}`, childPath()];
  return new Promise((resolve) => {
    const child = spawn(cmd[0]!, cmd.slice(1), {
      cwd: job.jobDir,
      // No credentials or config. The only variables are the limits, which the OS wrapper
      // (server/worker/sandbox-wrapper.sh) turns into cgroup and rlimit settings for the whole tree.
      env: wrapperEnv(limits),
      stdio: ["pipe", "pipe", "pipe"],
      // Its own process group, so the deadline kills everything it started, not just the child.
      detached: true,
    });
    let out = "";
    let bytes = 0;
    let settled = false;
    const done = (r: SandboxResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killTree(child.pid);
      rmSync(path.join(job.jobDir, "tmp"), { recursive: true, force: true });
      resolve(r);
    };
    job.signal?.addEventListener("abort", () => done({ ok: false, kind: "error", reason: "The job was stopped." }), { once: true });
    // Aggregate scratch: everything the job writes (temp spill, exports, an ingest's database),
    // measured from outside, across all files. prlimit caps single files; this caps the total.
    const inputs = new Set(Object.values(job.attach).map((f) => path.resolve(f)));
    const scratchCap = limits.tempMb * 1024 * 1024 * (job.mode === "ingest" ? 2 : 1);
    const scratch = setInterval(() => {
      if (jobBytes(job.jobDir, inputs) > scratchCap) done({ ok: false, kind: "too_large", reason: "The job used more scratch space than a server project allows and was stopped." });
    }, 1000);
    child.on("exit", () => clearInterval(scratch));
    const timer = setTimeout(() => done({ ok: false, kind: "timeout", reason: `The query took longer than ${Math.round(limits.deadlineMs / 1000)} seconds and was stopped.` }), limits.deadlineMs);
    child.stdout.on("data", (d: Buffer) => {
      bytes += d.length;
      if (bytes > limits.maxOutputBytes) return done({ ok: false, kind: "too_large", reason: "The result is too large. Add a filter or summarize it." });
      out += d.toString("utf8");
    });
    child.on("exit", (code, signal) => {
      if (settled) return;
      try {
        done(JSON.parse(out) as SandboxResult);
      } catch {
        // SIGKILL from outside is the memory cgroup (or the OOM killer); anything else is a crash.
        done(
          signal === "SIGKILL"
            ? { ok: false, kind: "killed", reason: "The query used more memory than a server project allows and was stopped. Add a filter or summarize first." }
            : { ok: false, kind: "crashed", reason: `The query engine stopped unexpectedly (${signal ?? `exit ${code}`}).` },
        );
      }
    });
    child.stdin.end(JSON.stringify({ mode: job.mode ?? "query", exportFormat: job.exportFormat, database: job.database, load: job.load ?? [], extensionDir: job.extensionDir, attach: job.attach, prelude: job.prelude, sql: job.sql, untrusted: job.untrusted, limits }));
  });
}

/** Production (or an explicit flag) refuses to run the sandbox as a plain child process. There is no production override. */
export function requiresWrapper(): boolean {
  if (process.env.NODE_ENV === "production") return true;
  if (process.env.ARTHUR_ALLOW_UNWRAPPED_SANDBOX === "1") return false;
  return process.env.ARTHUR_REQUIRE_SANDBOX_WRAPPER === "1";
}

function wrapperEnv(limits: SandboxLimits): NodeJS.ProcessEnv {
  return {
    ARTHUR_SB_MEMORY_MB: String(limits.memoryMb),
    ARTHUR_SB_PIDS: "64",
    ARTHUR_SB_SCRATCH_MB: String(limits.tempMb),
    ARTHUR_SB_CPU_SECONDS: String(Math.ceil(limits.deadlineMs / 1000) + 5),
  } as unknown as NodeJS.ProcessEnv;
}

/** Bytes written under a job directory, not counting the staged inputs. */
export function jobBytes(dir: string, inputs: Set<string>): number {
  let n = 0;
  const walk = (d: string) => {
    let entries: import("node:fs").Dirent[];
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (!inputs.has(f)) {
        try {
          n += statSync(f).size;
        } catch {
          /* removed meanwhile */
        }
      }
    }
  };
  walk(path.resolve(dir));
  return n;
}

function killTree(pid: number | undefined) {
  if (!pid) return;
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      /* already gone */
    }
  }
}

/**
 * Startup self-test of the OS boundary (D11, D26). Every probe must report a definite outcome:
 * exit 10 = contained, exit 3 = escaped. A crash, an unexpected exit or a timeout is
 * "inconclusive" and counts as a failure, so a broken probe can't pass as containment. Probes:
 *   - smoke: a real query job through the wrapper must succeed (the boundary can't just block everything);
 *   - network: a TCP connect out must fail;
 *   - memory: allocating and touching 3× the limit must be stopped (SIGKILL from the cgroup also counts);
 *   - filesystem: writing next to the job directory (a host path outside it) and into the worker's
 *     cache must fail; reading the worker cache must fail.
 * The worker refuses to start when this returns problems and the wrapper is required.
 */
export async function checkSandboxBoundary(opts: { wrapper?: string; jobDir: string; memoryMb?: number; cacheDir?: string }): Promise<string[]> {
  const wrapperStr = opts.wrapper ?? process.env.SANDBOX_WRAPPER ?? "";
  const wrapper = wrapperStr.split(" ").filter(Boolean);
  if (!wrapper.length) return ["SANDBOX_WRAPPER is not set"];
  const mem = opts.memoryMb ?? 256;
  const env = wrapperEnv({ ...DEFAULT_LIMITS, memoryMb: mem, deadlineMs: 15_000 });
  const run = (code: string) =>
    new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
      const c = spawn(wrapper[0]!, [...wrapper.slice(1), process.execPath, "-e", code], { cwd: opts.jobDir, env, stdio: "ignore", detached: true });
      const t = setTimeout(() => killTree(c.pid), 20_000);
      c.on("exit", (code, signal) => (clearTimeout(t), resolve({ code, signal })));
      c.on("error", () => (clearTimeout(t), resolve({ code: 127, signal: null })));
    });
  const verdict = (name: string, r: { code: number | null; signal: NodeJS.Signals | null }, escaped: string, killedIsContained = false) => {
    if (r.code === 10 || (killedIsContained && r.signal === "SIGKILL")) return null;
    if (r.code === 3) return escaped;
    return `the ${name} probe was inconclusive (${r.signal ?? `exit ${r.code}`})`;
  };
  const problems: string[] = [];
  const outside = path.join(path.dirname(path.resolve(opts.jobDir)), `arthur-probe-${process.pid}`);
  const cache = path.resolve(opts.cacheDir ?? process.env.ARTHUR_CACHE_DIR ?? ".data/cache");
  const js = JSON.stringify;
  const checks: [string, string, string, boolean?][] = [
    ["network", "const s=require('net').connect(443,'1.1.1.1');s.on('connect',()=>process.exit(3));s.on('error',()=>process.exit(10));setTimeout(()=>process.exit(10),5000)", "the network is reachable from the sandbox"],
    ["memory", `try{const a=[];for(let i=0;i<${Math.ceil((mem * 3) / 16)};i++){a.push(Buffer.alloc(16*1024*1024,1))}process.exit(3)}catch{process.exit(10)}`, `a process could allocate ${mem * 3} MB with a ${mem} MB limit`, true],
    ["write", `try{require('fs').writeFileSync(${js(outside)},'x');process.exit(3)}catch{process.exit(10)}`, "the sandbox can write outside its job directory"],
    ["cache-write", `try{require('fs').mkdirSync(${js(cache)},{recursive:true});require('fs').writeFileSync(require('path').join(${js(cache)},'probe'),'x');process.exit(3)}catch{process.exit(10)}`, "the sandbox can write to the worker cache"],
    ["cache-read", `try{require('fs').readdirSync(${js(cache)});process.exit(3)}catch{process.exit(10)}`, "the sandbox can read the worker cache"],
  ];
  for (const [name, code, escaped, killed] of checks) {
    const p = verdict(name, await run(code), escaped, killed);
    if (p) problems.push(p);
  }
  // Clean up anything an escaping probe left behind.
  rmSync(outside, { force: true });
  rmSync(path.join(cache, "probe"), { force: true });
  // Positive smoke test: a real job through the real wrapper must work.
  const smoke = await runSandboxed({ jobDir: opts.jobDir, attach: {}, prelude: [], sql: "SELECT 42 AS x", untrusted: true, wrapper: wrapperStr });
  if (!smoke.ok || smoke.rows[0]?.[0] !== 42) problems.push(`a real query can't run inside the sandbox (${smoke.ok ? "wrong result" : smoke.reason})`);
  return problems;
}
