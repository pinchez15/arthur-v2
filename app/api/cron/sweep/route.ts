// Housekeeping on a schedule (vercel.json crons): resume ingests a crashed function left behind,
// sweep purges, expire stale uploads and retire projects past retention (D18, D23, D31).
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { runIngest, runLifecycle, runPurges } from "@/lib/server/worker";

export const dynamic = "force-dynamic";
export const maxDuration = 800;

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  const got = req.headers.get("authorization") ?? "";
  const want = `Bearer ${secret}`;
  return !!secret && got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  const started = Date.now();
  let ingests = 0;
  // Leave room in this function's time for the purge and lifecycle passes.
  while (Date.now() - started < 60_000 && (await runIngest())) ingests++;
  const purges = await runPurges();
  const lifecycle = await runLifecycle();
  return NextResponse.json({ ingests, purges, ...lifecycle }, { headers: { "cache-control": "no-store" } });
}
