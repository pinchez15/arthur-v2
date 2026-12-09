// Truefield over MCP (PRD §7.10): Claude, ChatGPT, Gemini and any other MCP client call the same
// story method engine the website uses. The agent supplies the content (audience, action, main
// point, focus, headline); Truefield supplies the design and the story check.
import { z } from "zod";
import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { checkStory, RULES, ENGINE_VERSION, type CheckResult } from "@/lib/story";
import { StoryBrief } from "@/lib/model/schema";
import { rasterize, renderForAgent, RenderError, RenderInput, MAX_ROWS } from "./render";
import type { BrandKit } from "./brand";
import { CHART_VIEW_HTML } from "./view";

export const VIEW_URI = "ui://truefield/chart-v1.html";

export const INSTRUCTIONS = `Truefield turns data into presentation charts that make one point, using the storytelling-with-data method: gray by default, one accent on what matters, no clutter, and a headline that states the takeaway. Truefield decides the design; the user decides the story.

Before calling render_chart, make sure you know these, and ask the user for any they haven't given (one short question at a time is fine):
1. Who the audience is.
2. What the audience should know or do after seeing the chart.
3. The main point, in one sentence: what the chart should make obvious.
4. Which value, category or series carries that point (this becomes the focus).

Then call render_chart with the data, the chart type, the focus, and a headline that states the user's main point as a takeaway (for example "Gentoo penguins are the heaviest by a wide margin", not "Body mass by species"). Use the user's words for the point. Do not invent a conclusion the user hasn't stated or the data doesn't show; if the data doesn't support the point, say so and ask.

After the chart, relay the story check briefly: say which findings matter and offer to fix them. Don't restate the whole chart in text; the user can see it.`;

/** What a tool call needs from the request: who is asking, and their team's brand kit, if any. */
export interface AgentContext {
  userId: string | null;
  brand: BrandKit | null;
}

const summary = (title: string, check: CheckResult, notes: string[], rows: number) =>
  [
    `Rendered "${title}" (${rows} mark${rows === 1 ? "" : "s"}).`,
    ...notes.map((n) => `Note: ${n}.`),
    `Story check: ${check.score}/100.`,
    ...(check.findings.length ? check.findings.map((f) => `- [${f.severity}] ${f.message} Fix: ${f.fix}`) : ["- Nothing to fix: the chart follows the method."]),
  ].join("\n");

export function registerTruefield(server: McpServer, context: (ctx: ServerContext) => Promise<AgentContext>) {
  registerAppResource(server, "Truefield chart", VIEW_URI, { description: "Shows a Truefield chart with its story check and downloads." }, async () => ({
    contents: [{ uri: VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: CHART_VIEW_HTML, _meta: { ui: { prefersBorder: true, csp: { resourceDomains: [], connectDomains: [] } } } }],
  }));

  registerAppTool(
    server,
    "render_chart",
    {
      title: "Make a chart",
      description: `Draw a presentation-ready chart that makes one point, and check it against the story method. Send the data (CSV text or rows, up to ${MAX_ROWS.toLocaleString()} rows), the chart type and fields, the focus, and a headline stating the user's main point. Returns the chart image, a 0-100 story-check score with findings, and, in apps that support it, an interactive view with PNG and SVG downloads. Ask the user for the audience, what they should do, and the main point first if you don't know them.`,
      inputSchema: RenderInput,
      annotations: { title: "Make a chart", readOnlyHint: true, openWorldHint: false, idempotentHint: true },
      _meta: { ui: { resourceUri: VIEW_URI } },
    },
    async (args, ctx) => {
      const { brand } = await context(ctx);
      try {
        const r = await renderForAgent(args, brand);
        // Twice the size for slides: crisp when projected or printed.
        const big = rasterize(r.svg, 2);
        return {
          content: [
            { type: "image", data: r.png.toString("base64"), mimeType: "image/png" },
            { type: "text", text: summary(r.title, r.check, r.notes, r.rowCount) },
          ],
          structuredContent: { title: r.title, score: r.check.score, findings: r.check.findings.map(({ rule, severity, message, fix }) => ({ rule, severity, message, fix })), notes: r.notes, width: r.width, height: r.height, engineVersion: r.engineVersion },
          // For the view only: the files behind the download buttons.
          _meta: { "truefield/png": big.toString("base64"), "truefield/svg": r.svg, "truefield/file": fileName(r.title) },
        };
      } catch (e) {
        if (e instanceof RenderError) return { content: [{ type: "text", text: e.message }], isError: true };
        throw e;
      }
    },
  );

  server.registerTool(
    "check_story",
    {
      title: "Check a story",
      description: "Check a multi-chart story against the story method: the brief (audience, action, main point) and each point's headline in order. Returns a 0-100 score and findings. Use it before the user presents, and after they revise.",
      inputSchema: z.object({
        brief: StoryBrief.describe("The user's audience, what they should know or do, and the main point in one sentence."),
        headlines: z.array(z.string().max(200)).max(30).describe("Each story point's headline, in presentation order."),
      }),
      annotations: { title: "Check a story", readOnlyHint: true, openWorldHint: false, idempotentHint: true },
    },
    async ({ brief, headlines }) => {
      const check = checkStory({ brief, points: headlines.map((title, i) => ({ id: `p${i + 1}`, title, worksheetId: `p${i + 1}` })) });
      const text = [`Story check: ${check.score}/100.`, ...(check.findings.length ? check.findings.map((f) => `- [${f.severity}] ${f.message} Fix: ${f.fix}`) : ["- Nothing to fix: the brief is complete and every headline states a point."])].join("\n");
      return { content: [{ type: "text", text }], structuredContent: { score: check.score, findings: check.findings.map(({ rule, severity, message, fix }) => ({ rule, severity, message, fix })) } };
    },
  );

  server.registerTool(
    "story_method",
    {
      title: "How Truefield charts work",
      description: "The questions to ask before making a chart, and every rule the story check applies, with its severity. Call it when the user asks how Truefield decides the design or what a finding means.",
      inputSchema: z.object({}),
      annotations: { title: "How Truefield charts work", readOnlyHint: true, openWorldHint: false, idempotentHint: true },
    },
    async () => ({
      content: [{ type: "text", text: `${INSTRUCTIONS}\n\nStory check rules (engine ${ENGINE_VERSION}):\n${Object.entries(RULES).map(([id, r]) => `- ${id} (${r.appliesTo}, ${r.severity})`).join("\n")}\n\nScore: 100 minus 15 per high, 8 per medium and 3 per low finding.` }],
    }),
  );

  server.registerPrompt(
    "make_a_chart",
    { title: "Make a chart that makes a point", description: "Start a chart with Truefield: it asks for the audience, the action and the main point before drawing anything." },
    () => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: "I want to make a chart with Truefield. Before drawing anything, ask me who the audience is, what they should know or do, and my main point in one sentence. Then ask which value or series matters most, and make the chart with that as the focus and my point as the headline. If I haven't shared the data yet, ask me for it.",
          },
        },
      ],
    }),
  );
}

const fileName = (title: string) => (title.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").toLowerCase().slice(0, 80) || "chart");
