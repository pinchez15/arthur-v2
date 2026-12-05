// Wakes the ingest worker for a queued job (D30): an authenticated POST to the long-running
// worker's /wake (server/worker/run.ts), which also polls; without a worker URL the job runs in this process
// right after the response in development only; production leaves it queued for the worker.
import { runIngest } from "./worker";

export async function dispatchIngest(jobId: string): Promise<void> {
  const hook = process.env.ARTHUR_WORKER_WAKE_URL ?? (process.env.ARTHUR_WORKER_URL ? new URL("/wake", process.env.ARTHUR_WORKER_URL).toString() : undefined);
  if (hook) {
    await fetch(hook, { method: "POST", headers: { authorization: `Bearer ${process.env.ARTHUR_WORKER_TOKEN ?? ""}`, "content-type": "application/json" }, body: JSON.stringify({ jobId }) }).catch((e) => console.error("[dispatch]", e));
    return;
  }
  // The web host never parses user files in production: the job stays queued for the worker, which polls.
  if (process.env.NODE_ENV === "production") {
    console.error("[dispatch] ARTHUR_WORKER_URL is not set; job left queued for the worker", jobId);
    return;
  }
  await runIngest(jobId).catch((e) => console.error("[ingest]", e));
}
