// Wakes the ingest worker for a queued job. Production uses the long-running worker
// (server/worker/run.ts, woken by Inngest per D9); without a worker URL the job runs in this process
// right after the response, which is how development and single-box installs work.
import { runIngest } from "./worker";

export async function dispatchIngest(jobId: string): Promise<void> {
  const hook = process.env.ARTHUR_WORKER_WAKE_URL ?? (process.env.ARTHUR_WORKER_URL ? new URL("/wake", process.env.ARTHUR_WORKER_URL).toString() : undefined);
  if (hook) {
    await fetch(hook, { method: "POST", headers: { authorization: `Bearer ${process.env.ARTHUR_WORKER_TOKEN ?? ""}`, "content-type": "application/json" }, body: JSON.stringify({ jobId }) }).catch((e) => console.error("[dispatch]", e));
    return;
  }
  await runIngest(jobId).catch((e) => console.error("[ingest]", e));
}
