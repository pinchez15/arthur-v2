// Shared wrapper for API route handlers: server mode must be enabled, the caller signed in, and
// every failure mapped to a plain-language JSON error (never a stack trace).
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { currentUser, serverEnabled, type User } from "./auth";
import { ApiError } from "./service";

type Ctx<P> = { params: Promise<P> };

export function route<P = Record<string, string>>(fn: (req: Request, user: User, params: P) => Promise<unknown>) {
  return async (req: Request, ctx: Ctx<P>) => {
    try {
      if (!serverEnabled()) return err(404, "Server processing isn't set up on this installation.");
      const user = await currentUser();
      if (!user) return err(401, "Sign in to use server projects.");
      const out = await fn(req, user, await ctx.params);
      return out instanceof Response ? out : NextResponse.json(out ?? { ok: true }, { headers: { "cache-control": "no-store" } });
    } catch (e) {
      if (e instanceof ApiError) return err(e.status, e.message);
      if (e instanceof ZodError) return err(400, "The request was malformed.");
      console.error("[api]", e);
      return err(500, "Something went wrong on the server. Your project wasn't changed.");
    }
  };
}

export const err = (status: number, error: string) => NextResponse.json({ error }, { status, headers: { "cache-control": "no-store" } });

export async function body(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ApiError(400, "The request body isn't valid JSON.");
  }
}

/** Origin the browser used, for building part-upload URLs in development. */
export const originOf = (req: Request) => new URL(req.url).origin;
