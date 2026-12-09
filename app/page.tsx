import Link from "next/link";
import { ArrowRight, BarChart3, ClipboardCheck, FileSpreadsheet, ImageDown, ShieldCheck, Sparkles } from "lucide-react";
import { Wordmark } from "@/components/brand/wordmark";
import { Button } from "@/components/ui/button";
import { HeroChart } from "@/components/landing/hero-chart";

export default function Landing() {
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="sticky top-0 z-30 border-b border-hairline bg-canvas/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between px-6">
          <Wordmark />
          <nav className="flex items-center gap-2">
            <Link href="#how" className="hidden rounded-full px-3 py-2 text-body-sm text-body hover:text-ink sm:inline-flex">
              How it works
            </Link>
            <Link href="#privacy" className="hidden rounded-full px-3 py-2 text-body-sm text-body hover:text-ink sm:inline-flex">
              Privacy
            </Link>
            <Link href="/connect" className="hidden rounded-full px-3 py-2 text-body-sm text-body hover:text-ink sm:inline-flex">
              Use it in your AI
            </Link>
            <Button asChild variant="secondary" size="sm">
              <Link href="/projects">Open Truefield</Link>
            </Button>
          </nav>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden">
          <div aria-hidden className="mesh pointer-events-none absolute inset-x-0 -top-24 h-[560px]" />
          <div className="relative mx-auto max-w-[1200px] px-6 pb-20 pt-24 text-center">
            <span className="inline-flex items-center gap-2 rounded-full bg-canvas/80 px-3 py-1 text-caption text-body shadow-hairline backdrop-blur">
              <Sparkles className="size-3.5" /> For statistics students and working analysts
            </span>
            <h1 className="mx-auto mt-6 max-w-3xl text-display-xl text-ink max-sm:text-display-lg">
              Raw data in. Charts you can explain out.
            </h1>
            <p className="mx-auto mt-5 max-w-xl text-body-lg text-body">
              Clean a messy file, pick the right chart with reasons you understand, and export it straight into your slides or assignment.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Button asChild variant="primary" size="pill">
                <Link href="/projects?new=1">
                  Start a project <ArrowRight />
                </Link>
              </Button>
              <Button asChild variant="secondary" size="pill">
                <Link href="/projects?sample=penguins">Try a sample dataset</Link>
              </Button>
            </div>
            <p className="mt-4 text-body-sm text-body">No account needed. Your files stay on this device unless you choose server processing.</p>
            <div className="mx-auto mt-14 max-w-4xl">
              <HeroChart />
            </div>
          </div>
        </section>

        <section id="how" className="border-t border-hairline bg-canvas-soft">
          <div className="mx-auto max-w-[1200px] px-6 py-24">
            <p className="eyebrow">How it works</p>
            <h2 className="mt-3 max-w-2xl text-display-lg">From a CSV to a chart you can defend.</h2>
            <div className="mt-12 grid gap-4 md:grid-cols-3">
              {[
                { icon: FileSpreadsheet, step: "01", title: "Check your data.", body: "See every column's type, blanks and odd values before you trust a single number. Fix them with named steps you can undo." },
                { icon: BarChart3, step: "02", title: "Choose the right chart.", body: "Drag fields onto shelves. Truefield suggests a chart and says why, and labels every summary so “sum” never hides behind a bar." },
                { icon: ImageDown, step: "03", title: "Export for your slides.", body: "Download sharp PNG or SVG images at slide size, with an optional source and method note underneath." },
              ].map(({ icon: Icon, step, title, body }) => (
                <div key={step} className="rounded-md bg-canvas p-6 shadow-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex size-9 items-center justify-center rounded-sm bg-canvas-soft-2 text-ink shadow-hairline">
                      <Icon className="size-4" />
                    </span>
                    <span className="font-mono text-caption text-body">{step}</span>
                  </div>
                  <h3 className="mt-5 text-display-sm">{title}</h3>
                  <p className="mt-2 text-body-sm text-body">{body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="bg-ink text-white">
          <div className="mx-auto grid max-w-[1200px] gap-12 px-6 py-24 md:grid-cols-2">
            <div>
              <p className="font-mono text-caption uppercase text-white/70">Made for assignments</p>
              <h2 className="mt-3 text-display-lg">Show your reasoning, not just a picture.</h2>
              <p className="mt-4 text-body-md text-white/75">
                Assignment mode walks you through checking, cleaning, charting and explaining. Truefield describes what each chart encodes and what it can&rsquo;t show. It never writes your conclusions for you.
              </p>
            </div>
            <ul className="grid gap-3 self-center">
              {[
                "Every cleaning step is named, counted and reversible.",
                "Aggregation is always labeled: “Average score by major”.",
                "Sampled and approximate numbers are marked as such.",
                "Each exported chart can carry its source and method note.",
              ].map((t) => (
                <li key={t} className="flex items-start gap-3 rounded-md bg-white/[0.06] px-4 py-3 text-body-sm text-white/90 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)]">
                  <ClipboardCheck className="mt-0.5 size-4 shrink-0 text-cyan" />
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="privacy" className="bg-canvas">
          <div className="mx-auto grid max-w-[1200px] gap-6 px-6 py-24 md:grid-cols-[1fr_1.2fr] md:items-center">
            <div>
              <p className="eyebrow">Where your data lives</p>
              <h2 className="mt-3 text-display-lg">Private by default. Bigger when you need it.</h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-md bg-canvas-soft p-6 shadow-hairline">
                <ShieldCheck className="size-5" />
                <h3 className="mt-4 text-body-md font-medium">On this device</h3>
                <p className="mt-1 text-body-sm text-body">Analysis runs in your browser. Nothing is uploaded, no account needed, and it works offline once loaded.</p>
              </div>
              <div className="rounded-md bg-canvas-soft p-6 shadow-hairline">
                <BarChart3 className="size-5" />
                <h3 className="mt-4 text-body-md font-medium">On Truefield&rsquo;s servers</h3>
                <p className="mt-1 text-body-sm text-body">For files too large for a laptop. You see where the file goes, its size and how long it&rsquo;s kept before anything uploads.</p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-hairline bg-canvas">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-6 py-10 text-body-sm text-body">
          <Wordmark />
          <p>Solo, private projects. No sharing, no tracking.</p>
        </div>
      </footer>
    </div>
  );
}
