import { after } from "next/server";
import { route } from "@/lib/server/route";
import { completeUpload } from "@/lib/server/service";
import { dispatchIngest } from "@/lib/server/dispatch";

export const dynamic = "force-dynamic";
// The import runs after the response, in this function (D31); its deadline sits under this limit.
export const maxDuration = 800;

export const POST = route<{ id: string }>(async (_req, user, { id }) => {
  const r = await completeUpload(user.id, id);
  after(() => dispatchIngest(r.jobId));
  return r;
});
