import { z } from "zod";
import { body, route } from "@/lib/server/route";
import { deleteProject, getProject, saveProject } from "@/lib/server/service";

export const dynamic = "force-dynamic";
type P = { id: string };

export const GET = route<P>(async (_req, user, { id }) => getProject(user.id, id));
export const PUT = route<P>(async (req, user, { id }) => {
  const b = z.object({ manifest: z.unknown(), version: z.number().int().positive() }).parse(await body(req));
  return saveProject(user.id, id, b.manifest, b.version);
});
export const DELETE = route<P>(async (_req, user, { id }) => {
  await deleteProject(user.id, id);
  return { ok: true };
});
