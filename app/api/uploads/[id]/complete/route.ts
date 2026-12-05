import { after } from "next/server";
import { route } from "@/lib/server/route";
import { completeUpload } from "@/lib/server/service";
import { dispatchIngest } from "@/lib/server/dispatch";

export const dynamic = "force-dynamic";

export const POST = route<{ id: string }>(async (_req, user, { id }) => {
  const r = await completeUpload(user.id, id);
  after(() => dispatchIngest(r.jobId));
  return r;
});
