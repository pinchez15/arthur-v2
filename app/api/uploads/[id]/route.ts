import { route } from "@/lib/server/route";
import { abortUpload } from "@/lib/server/service";

export const dynamic = "force-dynamic";

export const DELETE = route<{ id: string }>(async (_req, user, { id }) => {
  await abortUpload(user.id, id);
  return { ok: true };
});
