// Who is making this request. Production: Clerk (session JWT verified by Clerk's middleware).
// Development without Clerk keys: a signed dev cookie, enabled only when TRUEFIELD_DEV_AUTH=1 and not in production.
import { cookies } from "next/headers";
import { createHmac, timingSafeEqual } from "node:crypto";

export interface User {
  id: string;
  name: string;
}

export const authProvider = (): "clerk" | "dev" | null =>
  process.env.CLERK_SECRET_KEY ? "clerk" : process.env.TRUEFIELD_DEV_AUTH === "1" && process.env.NODE_ENV !== "production" ? "dev" : null;

export const serverEnabled = () => !!process.env.DATABASE_URL && authProvider() !== null;

const DEV_COOKIE = "truefield_dev_session";
const devSecret = () => process.env.TRUEFIELD_DEV_SECRET ?? "truefield-dev-only-secret";
const sign = (v: string) => createHmac("sha256", devSecret()).update(v).digest("base64url");

export function devCookieValue(userId: string, name: string) {
  const payload = Buffer.from(JSON.stringify({ id: userId, name })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export async function currentUser(): Promise<User | null> {
  const provider = authProvider();
  if (provider === "clerk") {
    const { auth, currentUser: cu } = await import("@clerk/nextjs/server");
    const { userId } = await auth();
    if (!userId) return null;
    const u = await cu();
    return { id: userId, name: u?.firstName ?? u?.username ?? "Your account" };
  }
  if (provider === "dev") {
    const raw = (await cookies()).get(DEV_COOKIE)?.value;
    if (!raw) return null;
    const [payload, sig] = raw.split(".");
    if (!payload || !sig) return null;
    const expected = sign(payload);
    if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    try {
      return JSON.parse(Buffer.from(payload, "base64url").toString()) as User;
    } catch {
      return null;
    }
  }
  return null;
}

export { DEV_COOKIE };
