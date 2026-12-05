// Long-running ingest worker for the Linux host (D9). Polls the job queue (lease-based, so several
// workers can run) and also accepts wake-ups on POST /wake. Run: pnpm worker (add --once to drain and exit).
import { createServer } from "node:http";
import { drainIngest, evictStaleCache, runLifecycle, runProjectQuery, runPurges } from "@/lib/server/worker";
import { ApiError } from "@/lib/server/service";
import { closeDb } from "@/lib/server/db";

if (process.argv.includes("--check")) {
  // Loads the whole module graph and exits: used by tests and deploy health checks.
  console.log("[worker] ok");
  process.exit(0);
}
if (process.argv.includes("--once")) {
  const n = await drainIngest();
  console.log(`[worker] processed ${n} job(s)`);
  await closeDb();
  process.exit(0);
}

let running = false;
let lastHousekeeping = 0;
async function tick() {
  if (running) return;
  running = true;
  try {
    const n = await drainIngest();
    if (n) console.log(`[worker] processed ${n} job(s)`);
    const p = await runPurges();
    if (p) console.log(`[worker] swept ${p} purge(s)`);
    // Housekeeping at most once a minute.
    if (Date.now() - lastHousekeeping > 60_000) {
      lastHousekeeping = Date.now();
      const l = await runLifecycle();
      if (l.reaped || l.expired || l.retired) console.log("[worker] lifecycle", l);
      await evictStaleCache();
    }
  } catch (e) {
    console.error("[worker]", e);
  } finally {
    running = false;
  }
}

if (!process.argv.includes("--no-poll")) setInterval(tick, Number(process.env.ARTHUR_WORKER_POLL_MS ?? 5000));
const port = Number(process.env.PORT ?? 8787);
const token = process.env.ARTHUR_WORKER_TOKEN ?? "";
const authorized = (auth: string | undefined) => !!token && auth === `Bearer ${token}`;

async function readJson(req: import("node:http").IncomingMessage, max = 512_000): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > max) throw new ApiError(413, "Request too large.");
    chunks.push(c as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

createServer(async (req, res) => {
  const send = (status: number, body?: unknown) => {
    if (body === undefined) return void res.writeHead(status).end();
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  };
  // Unauthorized callers get a bare 404, as if nothing were here.
  if (req.method !== "POST" || !authorized(req.headers.authorization)) return send(404);
  if (req.url === "/wake") {
    send(202);
    return void tick();
  }
  if (req.url === "/query") {
    try {
      const b = (await readJson(req)) as { uid?: unknown; projectId?: unknown; sql?: unknown };
      if (typeof b.uid !== "string" || typeof b.projectId !== "string" || typeof b.sql !== "string") throw new ApiError(400, "Bad query request.");
      return send(200, await runProjectQuery(b.uid, b.projectId, b.sql));
    } catch (e) {
      if (e instanceof ApiError) return send(e.status, { error: e.message });
      console.error("[worker] query", e);
      return send(500, { error: "The query failed on the server." });
    }
  }
  send(404);
}).listen(port, () => console.log(`[worker] listening on ${port}`));
if (!process.argv.includes("--no-poll")) void tick();
