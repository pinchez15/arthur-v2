import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { authProvider, currentUser, DEV_COOKIE, serverEnabled } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const enabled = serverEnabled();
  return NextResponse.json({ serverEnabled: enabled, authProvider: authProvider(), user: enabled ? await currentUser() : null }, { headers: { "cache-control": "no-store" } });
}

export async function DELETE() {
  (await cookies()).delete(DEV_COOKIE);
  return NextResponse.json({ ok: true });
}
