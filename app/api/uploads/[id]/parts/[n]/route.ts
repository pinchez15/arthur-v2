import { originOf, route } from "@/lib/server/route";
import { grantPart } from "@/lib/server/service";

export const dynamic = "force-dynamic";

export const POST = route<{ id: string; n: string }>(async (req, user, { id, n }) => grantPart(user.id, id, Number(n), originOf(req)));
