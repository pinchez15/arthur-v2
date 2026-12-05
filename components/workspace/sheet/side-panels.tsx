"use client";
import { useMemo, useState } from "react";
import { Check, CircleHelp, Eye, Filter, ListChecks, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { explain } from "@/lib/analysis/explain";
import { describeFilter } from "@/lib/query/chart";
import type { Worksheet, WorksheetFilter } from "@/lib/model/schema";
import { newId } from "@/lib/model/schema";
import { isNumeric, isTemporal } from "@/lib/query/types";
import { topValuesSql } from "@/lib/analysis/profile";
import { useSql } from "@/lib/client/use-query";
import { useDataset } from "@/lib/client/use-dataset";
import type { ChartState } from "@/lib/client/use-chart";
import { CATEGORICAL } from "@/lib/chart/theme";
import { cn } from "@/lib/utils";
import type { FieldItem } from "./shelves";
import { FieldIcon } from "./shelves";

type Update = (fn: (w: Worksheet) => void) => void;

export function ExplainPanel({ w, chart, update }: { w: Worksheet; chart: ChartState; update: Update }) {
  const e = useMemo(() => explain(w), [w]);
  if (!w.x && !w.y)
    return (
      <div className="grid gap-2 p-4">
        <h3 className="eyebrow flex items-center gap-1.5">
          <Eye className="size-3.5" /> What this chart shows
        </h3>
        <p className="text-body-sm text-body">Once you add fields, this panel explains what the chart encodes, what it can&rsquo;t tell you, and what to check before using it.</p>
      </div>
    );
  return (
    <div className="grid gap-5 p-4">
      <section>
        <h3 className="eyebrow flex items-center gap-1.5">
          <Eye className="size-3.5" /> What this chart shows
        </h3>
        <ul className="mt-2 grid gap-1.5 text-body-sm text-ink">
          {e.shows.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      </section>
      <section>
        <h3 className="eyebrow flex items-center gap-1.5">
          <CircleHelp className="size-3.5" /> What it can&rsquo;t tell you
        </h3>
        <ul className="mt-2 grid gap-1.5 text-body-sm text-body">
          {e.cannot.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      </section>
      {(e.checks.length > 0 || (chart.query?.labels.notes.length ?? 0) > 0 || chart.truncated) && (
        <section>
          <h3 className="eyebrow flex items-center gap-1.5">
            <ListChecks className="size-3.5" /> Check before you use it
          </h3>
          <ul className="mt-2 grid gap-1.5 text-body-sm text-body">
            {chart.truncated && <li className="text-warning-deep">Only the first 5,000 marks are drawn. Filter or group further to see everything.</li>}
            {chart.query?.labels.notes.filter((n) => !e.shows.some((x) => x.slice(0, 24) === n.slice(0, 24)) && !/^Box: /.test(n)).map((n) => (
              <li key={n}>{n}</li>
            ))}
            {e.checks.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </section>
      )}
      <section className="rounded-md bg-canvas-soft p-3 shadow-hairline">
        <Label htmlFor="ws-notes">Your explanation</Label>
        <p className="mt-0.5 text-caption text-body">In your own words: what does this chart show, and what are its limits? Arthur doesn&rsquo;t write this for you.</p>
        <textarea
          id="ws-notes"
          value={w.notes ?? ""}
          onChange={(ev) => update((x) => void (x.notes = ev.target.value))}
          rows={5}
          className="mt-2 w-full resize-y rounded-sm bg-canvas p-2 text-body-sm shadow-[inset_0_0_0_1px_var(--color-hairline)] outline-none focus:shadow-[inset_0_0_0_1px_var(--color-ink)]"
        />
      </section>
    </div>
  );
}

function Row({ label, children, htmlFor }: { label: string; children: React.ReactNode; htmlFor?: string }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={htmlFor} className="text-caption">
        {label}
      </Label>
      {children}
    </div>
  );
}

export function FormatPanel({ w, chart, update }: { w: Worksheet; chart: ChartState; update: Update }) {
  const f = w.format;
  const set = <K extends keyof Worksheet["format"]>(k: K, v: Worksheet["format"][K]) => update((x) => void (x.format[k] = v));
  const auto = chart.query?.labels;
  const single = !w.color && ["bar", "line", "area", "histogram", "scatter"].includes(w.chart);
  return (
    <div className="grid gap-4 p-4">
      <Row label="Title" htmlFor="f-title">
        <Input id="f-title" value={f.title ?? ""} placeholder={auto?.title} onChange={(e) => set("title", e.target.value || undefined)} />
      </Row>
      <Row label="Subtitle" htmlFor="f-sub">
        <Input id="f-sub" value={f.subtitle ?? ""} placeholder="Optional" onChange={(e) => set("subtitle", e.target.value || undefined)} />
      </Row>
      {w.chart !== "table" && w.chart !== "map" && (
        <div className="grid grid-cols-2 gap-2">
          <Row label="X axis title" htmlFor="f-x">
            <Input id="f-x" value={f.xTitle ?? ""} placeholder={auto?.xTitle} onChange={(e) => set("xTitle", e.target.value || undefined)} />
          </Row>
          <Row label="Y axis title" htmlFor="f-y">
            <Input id="f-y" value={f.yTitle ?? ""} placeholder={auto?.yTitle} onChange={(e) => set("yTitle", e.target.value || undefined)} />
          </Row>
        </div>
      )}
      {["bar", "stacked_bar", "line", "area", "table"].includes(w.chart) && (
        <Row label="Sort">
          <Select
            value={f.sort}
            onValueChange={(v) => set("sort", v as typeof f.sort)}
            options={[
              { value: "none", label: "By category (A → Z)" },
              { value: "x_desc", label: "By category (Z → A)" },
              { value: "desc", label: "By value, largest first" },
              { value: "asc", label: "By value, smallest first" },
            ]}
          />
        </Row>
      )}
      <Row label="Numbers">
        <Select
          value={f.numberFormat}
          onValueChange={(v) => set("numberFormat", v as typeof f.numberFormat)}
          options={[
            { value: "auto", label: "Automatic" },
            { value: "integer", label: "Whole number", hint: "1,234" },
            { value: "decimal", label: "Two decimals", hint: "1,234.56" },
            { value: "percent", label: "Percent", hint: "12.3%" },
            { value: "currency", label: "Currency", hint: "$1,234.56" },
            { value: "compact", label: "Compact", hint: "1.23k" },
          ]}
        />
      </Row>
      {w.chart === "histogram" && (
        <Row label="Number of bins" htmlFor="f-bins">
          <Input id="f-bins" type="number" min={2} max={200} value={f.binCount ?? ""} placeholder="Automatic (Freedman–Diaconis)" onChange={(e) => set("binCount", e.target.value ? Math.max(2, Math.min(200, Number(e.target.value))) : undefined)} />
        </Row>
      )}
      {(w.chart === "heatmap" || w.chart === "map") && (
        <Row label="Color scale">
          <Select value={f.palette} onValueChange={(v) => set("palette", v as typeof f.palette)} options={[{ value: "sequential", label: "Sequential (low → high)" }, { value: "diverging", label: "Diverging (below ↔ above middle)" }]} />
        </Row>
      )}
      {w.chart === "map" && (
        <Row label="Geography">
          <Select value={w.geo ?? "us_states"} onValueChange={(v) => update((x) => void (x.geo = v as Worksheet["geo"]))} options={[{ value: "us_states", label: "US states" }, { value: "world_countries", label: "World countries" }]} />
        </Row>
      )}
      {single && (
        <Row label="Mark color">
          <div className="flex gap-1.5">
            {CATEGORICAL.map((c, i) => (
              <button
                key={c}
                onClick={() => set("color", i === 0 ? undefined : c)}
                aria-label={`Color ${i + 1}`}
                aria-pressed={(f.color ?? CATEGORICAL[0]) === c}
                className={cn("size-6 rounded-full shadow-hairline", (f.color ?? CATEGORICAL[0]) === c && "ring-2 ring-ink ring-offset-2")}
                style={{ background: c }}
              />
            ))}
          </div>
        </Row>
      )}
      {(w.chart === "bar" || w.chart === "line") && (
        <label className="flex items-center justify-between text-body-sm">
          Show values on marks <Switch checked={f.showLabels} onCheckedChange={(v) => set("showLabels", v)} />
        </label>
      )}
      <label className="flex items-center justify-between text-body-sm">
        <span>
          Show blank groups
          <span className="block text-caption text-body">Rows with a blank category appear as their own group.</span>
        </span>
        <Switch checked={f.nulls === "show"} onCheckedChange={(v) => set("nulls", v ? "show" : "hide")} />
      </label>
    </div>
  );
}

export function FiltersPanel({ w, fields, update }: { w: Worksheet; fields: FieldItem[]; update: Update }) {
  const [adding, setAdding] = useState(false);
  const remove = (id: string) => update((x) => void (x.filters = x.filters.filter((f) => f.id !== id)));
  const add = (f: WorksheetFilter) => {
    update((x) => void x.filters.push(f));
    setAdding(false);
  };
  return (
    <div className="grid gap-3 p-4">
      <p className="text-caption text-body">Filters change this chart only. They&rsquo;re listed under the chart so readers know.</p>
      {w.filters.map((f) => (
        <div key={f.id} className="flex items-start gap-2 rounded-md bg-canvas-soft p-2.5 shadow-hairline">
          <Filter className="mt-0.5 size-3.5 shrink-0 text-body" />
          <span className="flex-1 text-body-sm">{describeFilter(f)}</span>
          <Button variant="ghost" size="icon-sm" aria-label="Remove filter" onClick={() => remove(f.id)}>
            <Trash2 />
          </Button>
        </div>
      ))}
      <Popover open={adding} onOpenChange={setAdding}>
        <PopoverTrigger asChild>
          <Button variant="secondary" size="sm" className="justify-self-start">
            <Plus /> Add filter
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-80 p-0">
          <NewFilter w={w} fields={fields.filter((f) => !f.aggregate)} onAdd={add} onCancel={() => setAdding(false)} />
        </PopoverContent>
      </Popover>
    </div>
  );
}

function NewFilter({ w, fields, onAdd, onCancel }: { w: Worksheet; fields: FieldItem[]; onAdd: (f: WorksheetFilter) => void; onCancel: () => void }) {
  const [field, setField] = useState<string | undefined>();
  const f = fields.find((x) => x.name === field);
  const ds = useDataset(w.datasetId);
  const kind = !f ? null : isNumeric(f) ? "range" : isTemporal(f) ? "date_range" : "values";
  const vals = useSql(ds.data && f && kind === "values" ? topValuesSql(ds.data.sql, f.name, 200) : null);
  const [picked, setPicked] = useState<Set<string | null>>(new Set());
  const [exclude, setExclude] = useState(false);
  const [lo, setLo] = useState("");
  const [hi, setHi] = useState("");
  const [search, setSearch] = useState("");
  const ok = kind === "values" ? picked.size > 0 : lo !== "" || hi !== "";
  const submit = () => {
    if (!f || !kind) return;
    const id = newId("flt");
    if (kind === "values") onAdd({ id, kind, field: f.name, values: [...picked], exclude });
    else if (kind === "range") onAdd({ id, kind, field: f.name, min: lo === "" ? null : Number(lo), max: hi === "" ? null : Number(hi) });
    else onAdd({ id, kind: "date_range", field: f.name, from: lo || null, to: hi || null });
  };
  return (
    <div className="grid gap-3 p-3">
      <Select value={field} onValueChange={(v) => (setField(v), setPicked(new Set()), setLo(""), setHi(""))} placeholder="Filter by…" options={fields.map((x) => ({ value: x.name, label: x.name }))} />
      {kind === "values" && (
        <>
          <Input placeholder="Search values" value={search} onChange={(e) => setSearch(e.target.value)} className="h-8" />
          <div className="grid max-h-52 gap-0.5 overflow-y-auto">
            {vals.data?.rows
              .filter((r) => String(r[0] ?? "blank").toLowerCase().includes(search.toLowerCase()))
              .map(([v, n]) => {
                const key = v === null ? null : String(v);
                return (
                  <label key={String(key)} className="flex items-center gap-2 rounded-xs px-1.5 py-1 text-body-sm hover:bg-canvas-soft-2">
                    <Checkbox checked={picked.has(key)} onCheckedChange={(on) => setPicked((s) => { const n2 = new Set(s); if (on) n2.add(key); else n2.delete(key); return n2; })} />
                    <span className={cn("flex-1 truncate", key === null && "font-mono text-caption text-body")}>{key ?? "blank"}</span>
                    <span className="tabular font-mono text-caption text-body">{Number(n).toLocaleString()}</span>
                  </label>
                );
              })}
          </div>
          <label className="flex items-center justify-between text-body-sm">
            Exclude these instead <Switch checked={exclude} onCheckedChange={setExclude} />
          </label>
        </>
      )}
      {(kind === "range" || kind === "date_range") && (
        <div className="grid grid-cols-2 gap-2">
          <Input aria-label="From" type={kind === "range" ? "number" : "date"} placeholder="From" value={lo} onChange={(e) => setLo(e.target.value)} />
          <Input aria-label="To" type={kind === "range" ? "number" : "date"} placeholder="To" value={hi} onChange={(e) => setHi(e.target.value)} />
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          <X /> Cancel
        </Button>
        <Button variant="primary" size="sm" disabled={!ok} onClick={submit}>
          <Check /> Add
        </Button>
      </div>
    </div>
  );
}
