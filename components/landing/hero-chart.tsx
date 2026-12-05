// A static, hand-built product glimpse (no data, no network): a worksheet card with a labeled bar chart.
import { CATEGORICAL } from "@/lib/chart/theme";

const bars = [
  { label: "Adelie", v: 3706 },
  { label: "Chinstrap", v: 3733 },
  { label: "Gentoo", v: 5076 },
];

export function HeroChart() {
  const max = 6000;
  return (
    <div className="hairline-over overflow-hidden rounded-lg bg-canvas text-left shadow-5">
      <div className="flex items-center justify-between border-b border-hairline px-5 py-3">
        <div className="flex items-center gap-2">
          <span className="size-2 rounded-full bg-hairline-strong" />
          <span className="size-2 rounded-full bg-hairline-strong" />
          <span className="size-2 rounded-full bg-hairline-strong" />
          <span className="ml-3 font-mono text-caption text-body">penguins.csv · 344 rows</span>
        </div>
        <span className="rounded-full bg-canvas-soft-2 px-2 py-0.5 font-mono text-caption text-body shadow-hairline">Local · On this device</span>
      </div>
      <div className="grid md:grid-cols-[1fr_260px]">
        <div className="p-6">
          <p className="text-body-sm font-medium text-ink">Average body mass by species</p>
          <p className="mt-0.5 font-mono text-caption text-body">Average body mass (g) by species · 2 blank values left out</p>
          <div className="mt-5 grid grid-cols-[84px_1fr_56px] gap-3 text-caption text-body">
            <span className="font-medium">Species</span>
            <span />
            <span className="text-right">Mean (g)</span>
          </div>
          <div className="mt-2 grid gap-3" role="img" aria-label="Bar chart: Gentoo penguins average 5,076 g, Chinstrap 3,733 g, Adelie 3,706 g">
            {bars.map((b) => (
              <div key={b.label} className="grid grid-cols-[84px_1fr_56px] items-center gap-3">
                <span className="text-body-sm text-body">{b.label}</span>
                <div className="h-7 rounded-[3px] bg-canvas-soft-2">
                  <div className="h-full rounded-[3px]" style={{ width: `${(b.v / max) * 100}%`, background: CATEGORICAL[0] }} />
                </div>
                <span className="tabular text-right font-mono text-caption text-ink">{b.v.toLocaleString()}</span>
              </div>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-[84px_1fr_56px] gap-3">
            <span />
            <div className="flex justify-between font-mono text-[11px] text-body">
              <span>0 g</span>
              <span>3,000</span>
              <span>6,000</span>
            </div>
          </div>
          <p className="mt-1.5 grid grid-cols-[84px_1fr_56px] gap-3 text-caption text-body">
            <span />
            <span className="text-center">Average body mass (g)</span>
          </p>
        </div>
        <div className="border-t border-hairline bg-canvas-soft p-5 md:border-l md:border-t-0">
          <p className="eyebrow">What this chart shows</p>
          <p className="mt-2 text-body-sm text-body">Each bar is the <span className="text-ink">average</span> body mass for one species. Bars start at zero, so lengths compare fairly.</p>
          <p className="mt-3 eyebrow">It can&rsquo;t tell you</p>
          <p className="mt-2 text-body-sm text-body">How much individual penguins vary, or why the species differ.</p>
        </div>
      </div>
    </div>
  );
}
