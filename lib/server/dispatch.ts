// Runs a queued ingest (D31). The upload-complete route calls this in `after()`, so the import runs
// in the same function once the response is sent, within that route's time limit. The cron sweep
// (app/api/cron/sweep) picks up anything a crashed or timed-out function left queued or leased.
import { runIngest } from "./worker";

export async function dispatchIngest(jobId: string): Promise<void> {
  await runIngest(jobId).catch((e) => console.error("[ingest]", e));
}
