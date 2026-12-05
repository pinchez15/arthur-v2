// Long-running ingest worker for the Linux host (D9). Polls the job queue (lease-based, so several
// workers can run) and also accepts wake-ups on POST /wake. Run: pnpm worker (add --once to drain and exit).
import { createServer } from "node:http";
import { drainIngest } from "@/lib/server/worker";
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
async function tick() {
  if (running) return;
  running = true;
  try {
    const n = await drainIngest();
    if (n) console.log(`[worker] processed ${n} job(s)`);
  } catch (e) {
    console.error("[worker]", e);
  } finally {
    running = false;
  }
}

setInterval(tick, Number(process.env.ARTHUR_WORKER_POLL_MS ?? 5000));
const port = Number(process.env.PORT ?? 8787);
createServer((req, res) => {
  const ok = req.method === "POST" && req.url === "/wake" && req.headers.authorization === `Bearer ${process.env.ARTHUR_WORKER_TOKEN ?? ""}` && !!process.env.ARTHUR_WORKER_TOKEN;
  res.writeHead(ok ? 202 : 404).end();
  if (ok) void tick();
}).listen(port, () => console.log(`[worker] listening on ${port}`));
void tick();
