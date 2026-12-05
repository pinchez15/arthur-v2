// Long-running ingest worker for the Linux host (D9). Polls the job queue (lease-based, so several
// workers can run) and also accepts wake-ups on POST /wake. Run: node --experimental-strip-types server/worker/run.ts
import { createServer } from "node:http";
import { drainIngest } from "../../lib/server/worker.ts";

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
