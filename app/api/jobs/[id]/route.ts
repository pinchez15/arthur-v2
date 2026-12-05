import { route } from "@/lib/server/route";
import { getJob } from "@/lib/server/service";

export const dynamic = "force-dynamic";

export const GET = route<{ id: string }>(async (_req, user, { id }) => getJob(user.id, id));
