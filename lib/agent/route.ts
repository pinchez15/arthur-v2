// The /mcp route: Truefield's MCP server behind Clerk OAuth (PRD §7.10). Clients discover the
// sign-in through the protected resource metadata; each tool call carries the user's token.
import { isClerkAuthInfo, withClerkMcpAuth, type McpAuthOptions } from "@clerk/mcp-tools/next";
import { createMcpHandler } from "mcp-handler";
import { INSTRUCTIONS, registerTruefield, type AgentContext } from "./mcp";
import type { BrandKit } from "./brand";

import { MCP_URL } from "./url";
export { MCP_URL };

export const mcpAuthOptions = { resourceUrl: MCP_URL } satisfies McpAuthOptions;

type Verify = NonNullable<Parameters<typeof withClerkMcpAuth>[1]["verifyToken"]>;

export function makeMcpRoute(o: { verifyToken?: Verify; brandFor?: (userId: string) => Promise<BrandKit | null> } = {}) {
  const handler = createMcpHandler(
    (server) =>
      registerTruefield(server, async (ctx): Promise<AgentContext> => {
        const a = ctx.http?.authInfo;
        // Clerk's verified identity in production; a test verifier puts the user in extra.userId too.
        const userId = (isClerkAuthInfo(a) ? a.extra.userId : (a?.extra?.userId as string | undefined)) ?? null;
        return { userId, brand: userId && o.brandFor ? await o.brandFor(userId) : null };
      }),
    { serverInfo: { name: "truefield", version: "1.0.0" }, instructions: INSTRUCTIONS },
  );
  const authed = o.verifyToken
    ? withClerkMcpAuth(handler, { ...mcpAuthOptions, verifyToken: o.verifyToken })
    : withClerkMcpAuth(handler, { ...mcpAuthOptions, clerkClient: async () => (await import("@clerk/nextjs/server")).clerkClient() });

  // Browser-based clients (MCP Inspector) need to read the 401 challenge and send MCP headers.
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id, Mcp-Method, Mcp-Name",
    "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
  };
  const route = async (req: Request) => {
    const res = await authed(req);
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(cors)) headers.set(k, v);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  };
  const preflight = () => new Response(null, { status: 204, headers: cors });
  return { route, preflight };
}
