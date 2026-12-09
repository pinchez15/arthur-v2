// The in-chat view, hosted the way Claude and ChatGPT host it: a sandboxed iframe speaking the MCP
// Apps protocol. It must initialize, draw the result, list the findings and ask the host to download.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import http from "node:http";
import { chromium } from "@playwright/test";
import { CHART_VIEW_HTML } from "./view";
import { makeMcpRoute, MCP_URL } from "./route";

const penguins = readFileSync(path.join(process.cwd(), "public/samples/penguins.csv"), "utf8");

async function realResult() {
  const { route } = makeMcpRoute({ verifyToken: async (t) => ({ token: t, clientId: "c", scopes: [], expiresAt: Math.floor(Date.now() / 1000) + 600, extra: { userId: "u" } }) });
  const post = (body: unknown) => route(new Request(MCP_URL, { method: "POST", headers: { authorization: "Bearer t", "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" }, body: JSON.stringify(body) }));
  await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
  const res = await post({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "render_chart", arguments: { csv: penguins, chart: "bar", x: { field: "species" }, y: { field: "body_mass_g", agg: "avg" }, focus: ["Gentoo"] } } });
  const text = await res.text();
  return JSON.parse(text.startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data: "))!.slice(6)).result;
}

describe("chart view in a host", () => {
  it("initializes, shows the chart and findings, and asks the host to download", async () => {
    const result = await realResult();
    const host = `<!doctype html><iframe id="v" src="/view" sandbox="allow-scripts" style="width:900px;height:900px;border:0"></iframe>
        <script>
          window.log = [];
          const frame = document.getElementById("v");
          window.addEventListener("message", (e) => {
            const m = e.data; window.log.push(m.method || ("result:" + m.id));
            if (m.method === "ui/initialize") frame.contentWindow.postMessage({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2026-01-26", hostInfo: { name: "test-host", version: "1" }, hostCapabilities: {}, hostContext: {} } }, "*");
            if (m.method === "ui/notifications/initialized") fetch("/result").then((r) => r.json()).then((r) => frame.contentWindow.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: r }, "*"));
            if (m.method === "ui/download-file") { window.download = m.params; frame.contentWindow.postMessage({ jsonrpc: "2.0", id: m.id, result: {} }, "*"); }
          });
        </script>`;
    const server = http.createServer((req, res) => {
      const body = req.url === "/view" ? CHART_VIEW_HTML : req.url === "/result" ? JSON.stringify(result) : host;
      res.writeHead(200, { "content-type": req.url === "/result" ? "application/json" : "text/html" }).end(body);
    });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    const browser = await chromium.launch({ channel: "chrome" });
    try {
      const page = await browser.newPage();
      await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/`);
      const view = page.frameLocator("#v");
      await view.locator("#chart").waitFor({ state: "visible", timeout: 10_000 });
      expect(await view.locator("#score").textContent()).toMatch(/^\d+\/100$/);
      expect(await view.locator("#findings li").count()).toBe(result.structuredContent.findings.length);
      await view.locator("#png").click();
      await page.waitForFunction(() => !!(window as unknown as { download?: unknown }).download);
      const d = await page.evaluate(() => (window as unknown as { download: { contents: { resource: { uri: string; mimeType: string } }[] } }).download);
      expect(d.contents[0]!.resource).toMatchObject({ mimeType: "image/png" });
      expect(d.contents[0]!.resource.uri).toMatch(/\.png$/);
      const log = await page.evaluate(() => (window as unknown as { log: string[] }).log);
      expect(log).toContain("ui/notifications/size-changed");
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, "view.png") });
    } finally {
      await browser.close();
      server.close();
    }
  }, 60_000);
});
