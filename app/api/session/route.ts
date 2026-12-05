import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { authProvider, currentUser, DEV_COOKIE, devCookieValue, serverEnabled } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const enabled = serverEnabled();
  return NextResponse.json({ serverEnabled: enabled, authProvider: authProvider(), user: enabled ? await currentUser() : null }, { headers: { "cache-control": "no-store" } });
}

export async function DELETE() {
  (await cookies()).delete(DEV_COOKIE);
  return NextResponse.json({ ok: true });
}

/** Development only (D7): act as a named test user. */
export async function POST(req: Request) {
  if (authProvider() !== "dev") return NextResponse.json({ error: "Not available" }, { status: 404 });
  const b = (await req.json().catch(() => null)) as { name?: unknown } | null;
  const name = typeof b?.name === "string" ? b.name.trim().slice(0, 60) : "";
  if (!name) return NextResponse.json({ error: "Enter a name." }, { status: 400 });
  const id = `dev_${name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "user"}`;
  (await cookies()).set(DEV_COOKIE, devCookieValue(id, name), { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
  return NextResponse.json({ ok: true });
}
