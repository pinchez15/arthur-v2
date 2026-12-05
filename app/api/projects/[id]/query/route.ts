import { z } from "zod";
import { body, route } from "@/lib/server/route";
import { runProjectQuery } from "@/lib/server/worker";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const POST = route<{ id: string }>(async (req, user, { id }) => runProjectQuery(user.id, id, z.object({ sql: z.string() }).parse(await body(req)).sql));
