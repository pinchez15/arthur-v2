// The MCP endpoint end to end over HTTP: OAuth challenge, discovery, tools, a real render and the view.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { makeMcpRoute, MCP_URL } from "./route";
import { VIEW_URI } from "./mcp";

const penguins = readFileSync(path.join(process.cwd(), "public/samples/penguins.csv"), "utf8");
const { route } = makeMcpRoute({
  verifyToken: async (token) => (token === "good" ? { token, clientId: "test-client", scopes: [], expiresAt: Math.floor(Date.now() / 1000) + 3600, extra: { userId: "user_test" } } : undefined),
});

let id = 0;
async function rpc(method: string, params: Record<string, unknown> = {}, o: { token?: string; session?: string } = {}) {
  const res = await route(
    new Request(MCP_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
        ...(o.token ? { authorization: `Bearer ${o.token}` } : {}),
        ...(o.session ? { "mcp-session-id": o.session } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
    }),
  );
  const text = await res.text();
  const json = text.startsWith("{") ? JSON.parse(text) : JSON.parse(text.split("\n").find((l) => l.startsWith("data: "))!.slice(6));
  return { status: res.status, headers: res.headers, json };
}
const init = (token?: string) => rpc("initialize", { protocolVersion: "2025-06-18", capabilities: { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } } }, clientInfo: { name: "test", version: "1" } }, { token });

describe("MCP endpoint", () => {
  it("challenges a bad token with the protected resource metadata", async () => {
    const res = await route(new Request(MCP_URL, { method: "POST", headers: { authorization: "Bearer nope", "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "story_method", arguments: {} } }) }));
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toMatch(/resource_metadata=.*oauth-protected-resource\/mcp/);
    expect(res.headers.get("access-control-expose-headers")).toMatch(/WWW-Authenticate/);
  });

  it("initializes with the story instructions and lists the tools, prompt and view", async () => {
    const r = await init("good");
    expect(r.status).toBe(200);
    expect(r.json.result.serverInfo.name).toBe("truefield");
    expect(r.json.result.instructions).toMatch(/Who the audience is/);
    const session = r.headers.get("mcp-session-id") ?? undefined;
    const tools = await rpc("tools/list", {}, { token: "good", session });
    const names = tools.json.result.tools.map((t: { name: string }) => t.name);
    expect(names).toEqual(expect.arrayContaining(["render_chart", "check_story", "story_method"]));
    const render = tools.json.result.tools.find((t: { name: string }) => t.name === "render_chart");
    expect(render._meta.ui.resourceUri).toBe(VIEW_URI);
    const prompts = await rpc("prompts/list", {}, { token: "good", session });
    expect(prompts.json.result.prompts.map((p: { name: string }) => p.name)).toContain("make_a_chart");
    const view = await rpc("resources/read", { uri: VIEW_URI }, { token: "good", session });
    expect(view.json.result.contents[0].mimeType).toBe("text/html;profile=mcp-app");
    expect(view.json.result.contents[0].text).toMatch(/ui\/initialize/);
    expect(view.json.result.contents[0].text).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
  });

  it("render_chart returns the image, the story check, and the files for the view", async () => {
    const r = await init("good");
    const session = r.headers.get("mcp-session-id") ?? undefined;
    const call = await rpc("tools/call", { name: "render_chart", arguments: { csv: penguins, chart: "bar", x: { field: "species" }, y: { field: "body_mass_g", agg: "avg" }, focus: ["Gentoo"], headline: "Gentoo penguins are the heaviest by far" } }, { token: "good", session });
    const res = call.json.result;
    expect(res.isError).toBeFalsy();
    expect(res.content[0]).toMatchObject({ type: "image", mimeType: "image/png" });
    expect(res.content[1].text).toMatch(/Story check: \d+\/100/);
    expect(res.structuredContent.title).toBe("Gentoo penguins are the heaviest by far");
    expect(Buffer.from(res._meta["truefield/png"], "base64").subarray(1, 4).toString()).toBe("PNG");
    expect(res._meta["truefield/svg"]).toMatch(/^<svg/);
  }, 60_000);

  it("a wrong column comes back as a tool error the agent can fix", async () => {
    const r = await init("good");
    const call = await rpc("tools/call", { name: "render_chart", arguments: { csv: penguins, chart: "bar", x: { field: "kind" }, y: { field: "body_mass_g", agg: "avg" } } }, { token: "good", session: r.headers.get("mcp-session-id") ?? undefined });
    expect(call.json.result.isError).toBe(true);
    expect(call.json.result.content[0].text).toMatch(/no column named "kind"/);
  });

  it("check_story critiques the brief and headlines without writing them", async () => {
    const r = await init("good");
    const call = await rpc("tools/call", { name: "check_story", arguments: { brief: { audience: "Board", action: "", mainPoint: "" }, headlines: ["", "Revenue by region"] } }, { token: "good", session: r.headers.get("mcp-session-id") ?? undefined });
    const rules = call.json.result.structuredContent.findings.map((f: { rule: string }) => f.rule);
    expect(rules).toContain("brief.missing");
    expect(rules).toContain("story.headlines");
  });
});
