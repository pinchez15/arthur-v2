import { body, route } from "@/lib/server/route";
import { ApiError, planUpload, startUpload } from "@/lib/server/service";

export const dynamic = "force-dynamic";
type P = { id: string };

export const GET = route<P>(async (req, user, { id }) => {
  const size = Number(new URL(req.url).searchParams.get("size"));
  if (!Number.isFinite(size) || size <= 0) throw new ApiError(400, "Missing file size.");
  return planUpload(user.id, id, size);
});
export const POST = route<P>(async (req, user, { id }) => startUpload(user.id, id, await body(req)));
