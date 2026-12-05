import { body, route } from "@/lib/server/route";
import { createProject, listProjects } from "@/lib/server/service";

export const dynamic = "force-dynamic";

export const GET = route(async (_req, user) => ({ projects: await listProjects(user.id) }));
export const POST = route(async (req, user) => createProject(user.id, ((await body(req)) as { manifest?: unknown })?.manifest));
