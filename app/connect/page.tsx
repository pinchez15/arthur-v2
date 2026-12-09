import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Wordmark } from "@/components/brand/wordmark";
import { Button } from "@/components/ui/button";
import { CopyField } from "@/components/connect/copy-field";
import { MCP_URL } from "@/lib/agent/url";

export const metadata: Metadata = { title: "Use Truefield in your AI · Truefield" };

const APPS = [
  {
    name: "Claude",
    steps: ["Open Settings, then Connectors.", "Choose Add custom connector, name it Truefield, and paste the URL.", "Sign in to Truefield when Claude asks. On a Team or Enterprise plan, an owner can add it once for everyone."],
  },
  {
    name: "ChatGPT",
    steps: ["Open Settings, then Apps.", "Add a custom app with the URL. Some plans need developer mode turned on first.", "Sign in to Truefield when ChatGPT asks."],
  },
  {
    name: "Gemini",
    steps: ["On gemini.google.com, open Settings, then Connected apps.", "Add a custom app with the URL (web only for now; not every account has this yet).", "Sign in to Truefield when Gemini asks."],
  },
];

const ASK = [
  ["Who is this for?", "The audience: a client, your manager, a class."],
  ["What should they do?", "The decision or action after the last chart."],
  ["What's the point?", "One sentence. It becomes the headline."],
  ["What matters most?", "The value or series that gets the accent color."],
];

export default function ConnectPage() {
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="border-b border-hairline bg-canvas">
        <div className="mx-auto flex h-16 max-w-[1000px] items-center justify-between px-6">
          <Wordmark />
          <Button asChild variant="ghost" size="sm">
            <Link href="/">
              <ArrowLeft /> Home
            </Link>
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-[1000px] px-6 py-16">
        <p className="eyebrow">Truefield in your AI</p>
        <h1 className="mt-3 max-w-2xl text-display-lg">Make charts that make a point, right in the chat.</h1>
        <p className="mt-4 max-w-2xl text-body-md text-body">
          Add Truefield to Claude, ChatGPT or Gemini. Your AI sends the data and your point; Truefield draws the chart with the same rules as this site, checks the story, and shows it in the conversation with PNG and SVG downloads.
        </p>

        <section className="mt-10 grid gap-3 rounded-lg bg-canvas-soft p-6 shadow-hairline" aria-labelledby="url-h">
          <h2 id="url-h" className="text-body-md font-medium">
            Connector URL
          </h2>
          <CopyField value={MCP_URL} label="Connector URL" />
          <p className="text-body-sm text-body">You sign in with your Truefield account the first time.</p>
        </section>

        <section className="mt-12" aria-labelledby="apps-h">
          <h2 id="apps-h" className="text-display-sm">
            Add it to your app
          </h2>
          <div className="mt-5 grid gap-4 md:grid-cols-3">
            {APPS.map((a) => (
              <div key={a.name} className="rounded-md bg-canvas p-5 shadow-3">
                <h3 className="text-body-md font-medium">{a.name}</h3>
                <ol className="mt-3 grid list-decimal gap-2 pl-5 text-body-sm text-body">
                  {a.steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
          <div className="mt-4 grid gap-2 rounded-md bg-canvas p-5 shadow-3">
            <h3 className="text-body-md font-medium">Command-line agents</h3>
            <p className="text-body-sm text-body">Claude Code:</p>
            <CopyField value={`claude mcp add --transport http truefield ${MCP_URL}`} label="Claude Code command" />
            <p className="text-body-sm text-body">Gemini CLI, Cursor and other MCP clients: add a remote (HTTP) server with the connector URL.</p>
          </div>
        </section>

        <section className="mt-12" aria-labelledby="ask-h">
          <h2 id="ask-h" className="text-display-sm">
            What it asks you first
          </h2>
          <p className="mt-2 max-w-2xl text-body-sm text-body">Truefield owns the design; you own the story. Before it draws, your AI asks four questions. Answer them and the chart says what you mean.</p>
          <dl className="mt-5 grid gap-3 sm:grid-cols-2">
            {ASK.map(([q, a]) => (
              <div key={q} className="rounded-md bg-canvas-soft p-4 shadow-hairline">
                <dt className="text-body-sm font-medium text-ink">{q}</dt>
                <dd className="mt-1 text-body-sm text-body">{a}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-6 text-body-sm text-body">
            Try: &ldquo;Use Truefield to chart this sales data for Monday&rsquo;s leadership meeting.&rdquo; For cleaning, profiling and longer stories, use the{" "}
            <Link href="/projects" className="text-ink underline underline-offset-2">
              full Truefield app
            </Link>
            .
          </p>
        </section>
      </main>
    </div>
  );
}
