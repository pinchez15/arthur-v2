// Clerk session handling for server mode. Without Clerk keys (local-only installs and development)
// this is a pass-through, so local mode never depends on an auth service.
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";

const clerk = process.env.CLERK_SECRET_KEY ? import("@clerk/nextjs/server").then((m) => m.clerkMiddleware()) : null;

export default async function proxy(req: NextRequest, ev: NextFetchEvent) {
  if (!clerk) return NextResponse.next();
  return (await clerk)(req, ev);
}

export const config = {
  // Not on app pages: a visitor who never signs in is never redirected through Clerk (PRD §7.1).
  // Signed-in users keep their session fresh with Clerk's browser client (components/clerk-session).
  matcher: ["/api/:path*", "/sign-in/:path*", "/sign-out", "/mcp"],
};
