"use client";
import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { Archive, Check, ClipboardCopy, Download, FileSpreadsheet, Loader2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { useWorkspace } from "@/lib/store/workspace";
import { compileChart } from "@/lib/query/chart";
import { compileDataset } from "@/lib/query/pipeline";
import { rowsToObjects } from "@/lib/engine/result";
import { buildSpec, exportChart } from "@/lib/chart/render";
import { fileNameFor, fingerprint, footerLines, SIZES, svgToPng, tableSvg, withFooterPng, withFooterSvg, type SizeId } from "@/lib/chart/export";
import { exportProjectArchive } from "@/lib/store/archive";
import { getBrowserEngine } from "@/lib/engine/browser/duckdb";
import { dbNameFor } from "@/lib/store/local";
import { newId, type Project, type Worksheet } from "@/lib/model/schema";
import { friendlyError } from "@/lib/client/use-query";
import { CHART_ICON } from "./sheet/chart-icons";
import { cn } from "@/lib/utils";

function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function renderOne(project: Project, w: Worksheet, opts: { format: "png" | "svg"; size: SizeId; scale: number; source: string; method: boolean }): Promise<Blob> {
  const engine = useWorkspace.getState().engine!;
  const ds = project.datasets.find((d) => d.id === w.datasetId)!;
  const compiled = await compileDataset(project, w.datasetId, { describe: engine.describe });
  const q = compileChart({ worksheet: w, datasetSql: compiled.sql, columns: compiled.columns, calcFields: ds.calcFields });
  const values = rowsToObjects(await engine.query(q.sql));
  const { width, height } = SIZES[opts.size];
  const lines = footerLines(project, w, q, opts);
  if (w.chart === "table") {
    const svg = withFooterSvg(tableSvg(q.labels.title, q.spec.columns as never, values, width), lines);
    return opts.format === "svg" ? new Blob([svg], { type: "image/svg+xml" }) : svgToPng(svg, opts.scale);
  }
  const spec = await buildSpec(q, w, values, { width: width - 40, height: height - 40 - lines.length * 20, forExport: true });
  spec.spec.title = { text: q.labels.title, subtitle: [w.format.subtitle, q.labels.aggregation].filter(Boolean) as string[] };
  const blob = await exportChart(spec, opts.format, opts.scale);
  if (opts.format === "png") return withFooterPng(blob, lines, opts.scale);
  return new Blob([withFooterSvg(await blob.text(), lines)], { type: "image/svg+xml" });
}

export function ExportView() {
  const project = useWorkspace((s) => s.project)!;
  const update = useWorkspace((s) => s.update);
  const engine = useWorkspace((s) => s.engine);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(project.worksheets.slice(0, 1).map((w) => w.id)));
  const [format, setFormat] = useState<"png" | "svg">("png");
  const [size, setSize] = useState<SizeId>("slide");
  const [scale, setScale] = useState(2);
  const [source, setSource] = useState("");
  const [method, setMethod] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [includeData, setIncludeData] = useState(true);

  const status = useMemo(
    () =>
      Object.fromEntries(
        project.worksheets.map((w) => {
          const last = [...project.exports].reverse().find((e) => e.worksheetId === w.id);
          return [w.id, !last ? "never" : last.fingerprint === fingerprint(project, w) ? "current" : "stale"] as const;
        }),
      ),
    [project],
  );

  const record = (w: Worksheet, fileName: string) =>
    update((p) => {
      p.exports.push({ id: newId("exp"), worksheetId: w.id, at: Date.now(), format, fingerprint: fingerprint(p, w), fileName });
      p.exports = p.exports.slice(-200);
    });

  const run = async () => {
    const ws = project.worksheets.filter((w) => selected.has(w.id));
    setBusy("charts");
    let ok = 0;
    for (const w of ws) {
      try {
        const blob = await renderOne(project, w, { format, size, scale, source, method });
        const name = fileNameFor(w, format);
        download(blob, name);
        record(w, name);
        ok++;
      } catch (e) {
        toast.error(`${w.name}: ${friendlyError(e)}`);
      }
    }
    setBusy(null);
    if (ok) toast.success(`Exported ${ok} chart${ok === 1 ? "" : "s"}`);
  };

  const copy = async () => {
    const w = project.worksheets.find((x) => selected.has(x.id));
    if (!w) return;
    setBusy("copy");
    try {
      const blob = await renderOne(project, w, { format: "png", size, scale, source, method });
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      record(w, "(clipboard)");
      toast.success("Copied. Paste it into your slides or document.");
    } catch (e) {
      toast.error(`Couldn't copy: ${friendlyError(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const exportData = async (datasetId: string, kind: "csv" | "parquet") => {
    if (!engine) return;
    setBusy(`data:${datasetId}`);
    try {
      const ds = project.datasets.find((d) => d.id === datasetId)!;
      const compiled = await compileDataset(project, datasetId, { describe: engine.describe });
      const sql = `SELECT ${compiled.columns.map((c) => `"${c.name.replace(/"/g, '""')}"`).join(", ")} FROM (${compiled.sql}) ORDER BY __rid`;
      if (project.mode === "local") {
        const be = await getBrowserEngine(dbNameFor(project.id));
        const bytes = kind === "csv" ? await be.exportCsv(sql) : await be.exportParquetQuery(sql);
        download(new Blob([bytes as BlobPart]), `${ds.name.replace(/[^\w\-]+/g, "-")}${ds.cursor ? "-prepared" : ""}.${kind}`);
      } else {
        const res = await fetch(`/api/projects/${project.id}/datasets/${datasetId}/export?format=${kind}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sql }) });
        if (!res.ok) throw new Error((await res.json().catch(() => ({ error: "Export failed" }))).error);
        download(await res.blob(), `${ds.name}.${kind}`);
      }
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setBusy(null);
    }
  };

  const backup = async () => {
    setBusy("backup");
    try {
      download(await exportProjectArchive(project, includeData), `${project.name.replace(/[^\w\-]+/g, "-")}.arthur`);
      toast.success("Backup downloaded");
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-[1080px] gap-8 px-8 py-10">
        <div>
          <p className="eyebrow">Export</p>
          <h1 className="mt-2 text-display-lg">Take your work with you.</h1>
        </div>

        <section className="grid gap-0 overflow-hidden rounded-lg bg-canvas shadow-3 lg:grid-cols-[1fr_340px]">
          <div className="border-b border-hairline p-5 lg:border-b-0 lg:border-r">
            <div className="flex items-center justify-between">
              <h2 className="text-body-md font-medium">Charts</h2>
              {project.worksheets.length > 1 && (
                <Button variant="ghost" size="sm" onClick={() => setSelected(selected.size === project.worksheets.length ? new Set() : new Set(project.worksheets.map((w) => w.id)))}>
                  {selected.size === project.worksheets.length ? "Select none" : "Select all"}
                </Button>
              )}
            </div>
            {project.worksheets.length === 0 ? (
              <p className="mt-4 text-body-sm text-body">Build a chart in a sheet first.</p>
            ) : (
              <ul className="mt-3 grid gap-1">
                {project.worksheets.map((w) => {
                  const Icon = CHART_ICON[w.chart];
                  const st = status[w.id];
                  return (
                    <li key={w.id}>
                      <label className={cn("flex items-center gap-3 rounded-sm px-2 py-2 hover:bg-canvas-soft", selected.has(w.id) && "bg-canvas-soft")}>
                        <Checkbox checked={selected.has(w.id)} onCheckedChange={(on) => setSelected((s) => { const n = new Set(s); if (on) n.add(w.id); else n.delete(w.id); return n; })} />
                        <Icon className="size-4 text-body" />
                        <span className="min-w-0 flex-1 truncate text-body-sm">{w.name}</span>
                        {st === "stale" && (
                          <Badge tone="warning" className="gap-1" title="The chart or its data changed after you last exported it">
                            <TriangleAlert /> Changed since export
                          </Badge>
                        )}
                        {st === "current" && (
                          <Badge tone="success" className="gap-1">
                            <Check /> Exported
                          </Badge>
                        )}
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className="grid content-start gap-4 bg-canvas-soft p-5">
            <div className="grid grid-cols-2 gap-2">
              <div className="grid gap-1.5">
                <Label>Format</Label>
                <Select value={format} onValueChange={(v) => setFormat(v as "png" | "svg")} options={[{ value: "png", label: "PNG image" }, { value: "svg", label: "SVG (vector)" }]} />
              </div>
              <div className="grid gap-1.5">
                <Label>Size</Label>
                <Select value={size} onValueChange={(v) => setSize(v as SizeId)} options={(Object.keys(SIZES) as SizeId[]).map((k) => ({ value: k, label: SIZES[k].label, hint: `${SIZES[k].width}×${SIZES[k].height}` }))} />
              </div>
            </div>
            {format === "png" && (
              <div className="grid gap-1.5">
                <Label>Sharpness</Label>
                <Select value={String(scale)} onValueChange={(v) => setScale(Number(v))} options={[{ value: "1", label: "Standard (1×)" }, { value: "2", label: "Sharp, for slides (2×)" }, { value: "3", label: "Print (3×)" }]} />
              </div>
            )}
            <div className="grid gap-1.5">
              <Label htmlFor="ex-src">Source note</Label>
              <Input id="ex-src" placeholder="e.g. Palmer Station LTER, 2007–2009" value={source} onChange={(e) => setSource(e.target.value)} />
            </div>
            <label className="flex items-center justify-between gap-3 text-body-sm">
              <span>
                Add a method note
                <span className="block text-caption text-body">Summary used, filters and cleaning steps, under the chart.</span>
              </span>
              <Switch checked={method} onCheckedChange={setMethod} />
            </label>
            <div className="flex gap-2 pt-1">
              <Button variant="primary" className="flex-1" disabled={!selected.size || !!busy} onClick={run}>
                {busy === "charts" ? <Loader2 className="animate-spin" /> : <Download />} Download {selected.size > 1 ? `${selected.size} charts` : "chart"}
              </Button>
              <Button variant="secondary" disabled={selected.size !== 1 || !!busy || typeof ClipboardItem === "undefined"} onClick={copy} aria-label="Copy chart image">
                {busy === "copy" ? <Loader2 className="animate-spin" /> : <ClipboardCopy />}
              </Button>
            </div>
          </div>
        </section>

        <div className="grid gap-6 md:grid-cols-2">
          <section className="rounded-lg bg-canvas p-5 shadow-2">
            <h2 className="flex items-center gap-2 text-body-md font-medium">
              <FileSpreadsheet className="size-4" /> Prepared data
            </h2>
            <p className="mt-1 text-body-sm text-body">Your cleaned dataset, with every applied step. The original file is unchanged.</p>
            <ul className="mt-4 grid gap-2">
              {project.datasets.map((d) => (
                <li key={d.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-body-sm">{d.name}</span>
                  {(["csv", "parquet"] as const).map((k) => (
                    <Button key={k} variant="secondary" size="sm" disabled={!!busy} onClick={() => exportData(d.id, k)}>
                      {busy === `data:${d.id}` ? <Loader2 className="animate-spin" /> : null}
                      {k.toUpperCase()}
                    </Button>
                  ))}
                </li>
              ))}
              {project.datasets.length === 0 && <li className="text-body-sm text-body">No data yet.</li>}
            </ul>
          </section>
          <section className="rounded-lg bg-canvas p-5 shadow-2">
            <h2 className="flex items-center gap-2 text-body-md font-medium">
              <Archive className="size-4" /> Project backup
            </h2>
            <p className="mt-1 text-body-sm text-body">One .arthur file with your steps, charts and story. Import it on any device from the Projects page.</p>
            {project.mode === "local" && (
              <label className="mt-4 flex items-center justify-between gap-3 text-body-sm">
                Include the data itself <Switch checked={includeData} onCheckedChange={setIncludeData} />
              </label>
            )}
            <Button variant="secondary" className="mt-4" disabled={!!busy} onClick={backup}>
              {busy === "backup" ? <Loader2 className="animate-spin" /> : <Download />} Download backup
            </Button>
          </section>
        </div>
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-caption text-body">
          Exports are made on this device. Nothing is shared or published.
        </motion.p>
      </div>
    </div>
  );
}
