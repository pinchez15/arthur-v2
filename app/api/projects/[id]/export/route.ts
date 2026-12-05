// Server-mode table export (PRD §7.8): the worker writes the query's full result as CSV or Parquet
// inside its sandbox and stores it under the project; the browser downloads it from a short-lived link.
import { z } from "zod";
import { body, route } from "@/lib/server/route";
import { exportProject } from "@/lib/server/query";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const Body = z.object({ sql: z.string().min(1).max(200_000), format: z.enum(["csv", "parquet"]), fileName: z.string().min(1).max(200) });

export const POST = route<{ id: string }>(async (req, user, { id }) => {
  const b = Body.parse(await body(req));
  return exportProject(user.id, id, b.sql, b.format, new URL(req.url).origin, b.fileName.replace(/[^\w.\- ]+/g, "_"));
});
