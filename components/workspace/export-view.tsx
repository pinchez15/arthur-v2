"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Archive, Check, ClipboardCopy, Download, FileSpreadsheet, Loader2, Maximize2, TriangleAlert } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { useWorkspace } from "@/lib/store/workspace";
import { resultHash, snapshotQuery } from "@/lib/client/use-query";
import { compileChart, MAX_MARKS, methodLine } from "@/lib/query/chart";
import { compileDataset } from "@/lib/query/pipeline";
import { rowsToObjects } from "@/lib/engine/result";
import { buildSpec, exportChart } from "@/lib/chart/render";
import { assertWellFormedSvg, canvasMeasure, fileNameFor, fingerprint, footerHeight, footerLines, textScale, wrapFooter, SIZES, svgToPng, tableSvg, withFooterPng, withFooterSvg, type SizeId } from "@/lib/chart/export";
import { exportProjectArchive } from "@/lib/store/archive";
import { getBrowserEngine } from "@/lib/engine/browser/duckdb";
import { dbNameFor } from "@/lib/store/local";
import { newId, type Project, type Worksheet } from "@/lib/model/schema";
import { friendlyError } from "@/lib/client/use-query";
import { CHART_ICON } from "./sheet/chart-icons";
import { cn, formatCount } from "@/lib/utils";

function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

interface Rendered {
  blob: Blob;
  /** Which numbers the image shows: the hash of the result snapshot it was drawn from. */
  resultHash: string;
  /** Everything printed in the image, as text: the readable and accessible version of the preview. */
  text: { title: string; subtitle: string[]; x?: string; y?: string; color?: string; footer: string[] };
}

async function renderOne(project: Project, w: Worksheet, opts: { format: "png" | "svg"; size: SizeId; scale: number; source: string; method: boolean; transparent: boolean }): Promise<Rendered> {
  return renderWithText(project, w, opts);
}

async function renderWithText(project: Project, w: Worksheet, opts: { format: "png" | "svg"; size: SizeId; scale: number; source: string; method: boolean; transparent: boolean }): Promise<Rendered> {
  const engine = useWorkspace.getState().engine!;
  const ds = project.datasets.find((d) => d.id === w.datasetId)!;
  const compiled = await compileDataset(project, w.datasetId, { describe: engine.describe });
  const q = compileChart({ worksheet: w, datasetSql: compiled.sql, columns: compiled.columns, calcFields: ds.calcFields });
  // The snapshot the sheet displayed (same SQL, same data version), so the export draws exactly what the student saw.
  const values = rowsToObjects(await snapshotQuery(q.sql)).slice(0, MAX_MARKS);
  const hash = resultHash(values);
  const { width, height } = SIZES[opts.size];
  const t = textScale(width);
  const measure = await canvasMeasure();
  const lines = wrapFooter(footerLines(project, w, q, opts), { width, height, t, measure });
  const chartH = height - footerHeight(lines, t);
  const subtitle = [w.format.subtitle, methodLine(q.labels, values)].filter(Boolean) as string[];
  const text: Rendered["text"] = { title: q.labels.title, subtitle, footer: lines };
  if (w.chart === "table") {
    const svg = assertWellFormedSvg(withFooterSvg(tableSvg(q.labels.title, q.spec.columns as never, values, width, chartH, t, opts.transparent), lines, t, measure, opts.transparent));
    return { blob: opts.format === "svg" ? new Blob([svg], { type: "image/svg+xml" }) : await svgToPng(svg, opts.scale), text, resultHash: hash };
  }
  Object.assign(text, { x: q.labels.xTitle || undefined, y: q.labels.yTitle || undefined, color: q.labels.colorTitle });
  // autosize "fit" includes padding, axes and title, so the image is exactly width × height.
  const spec = await buildSpec(q, w, values, { width, height: chartH, forExport: true, textScale: t, transparent: opts.transparent });
  spec.spec.title = { text: q.labels.title, subtitle };
  const blob = await exportChart(spec, opts.format, opts.scale);
  if (opts.format === "png") return { blob: await withFooterPng(blob, lines, opts.scale, t, opts.transparent), text, resultHash: hash };
  return { blob: new Blob([assertWellFormedSvg(withFooterSvg(await blob.text(), lines, t, measure, opts.transparent))], { type: "image/svg+xml" }), text, resultHash: hash };
}

const fmtDims = (d: { width: number; height: number }, format: "png" | "svg", scale: number) =>
  format === "svg" ? `${d.width} × ${d.height} vector` : `${d.width * scale} × ${d.height * scale} px`;

const describeImage = (t: Rendered["text"]) =>
  [t.title, ...t.subtitle, t.x && `Horizontal axis: ${t.x}`, t.y && `Vertical axis: ${t.y}`, t.color && `Color: ${t.color}`, ...t.footer].filter(Boolean).join(". ");

/** The text printed in the exported image, at reading size: the preview thumbnail is too small to proof. */
function PrintedText({ text }: { text: Rendered["text"] }) {
  const rows: [string, string][] = [
    ["Title", text.title],
    ...(text.subtitle.length ? [["Subtitle", text.subtitle.join(" · ")] as [string, string]] : []),
    ...(text.x ? [["Horizontal axis", text.x] as [string, string]] : []),
    ...(text.y ? [["Vertical axis", text.y] as [string, string]] : []),
    ...(text.color ? [["Color", text.color] as [string, string]] : []),
    ...text.footer.map((l, i) => [i === 0 ? "Under the chart" : "", l] as [string, string]),
  ];
  return (
    <details className="mt-3 rounded-sm bg-canvas-soft px-3 py-2 text-caption shadow-hairline" open>
      <summary className="cursor-pointer select-none font-medium text-ink">Text printed on the image</summary>
      <dl className="mt-2 grid grid-cols-[120px_1fr] gap-x-3 gap-y-1">
        {rows.map(([k, v], i) => (
          <div key={i} className="contents">
            <dt className="text-body">{k}</dt>
            <dd className="min-w-0 text-ink">{v}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

/** Long enough for a full citation; the footer never takes more than a quarter of the image. */
const SOURCE_MAX = 240;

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
  const [background, setBackground] = useState<"white" | "transparent">("white");
  const transparent = background === "transparent";
  const [busy, setBusy] = useState<string | null>(null);
  const [includeData, setIncludeData] = useState(true);
  const dataVersion = useWorkspace((s) => s.dataVersion);

  // Live preview of the first selected chart, rendered by the same path as the download.
  const previewId = project.worksheets.find((w) => selected.has(w.id))?.id;
  const previewKey = previewId ? JSON.stringify([previewId, format, size, source, method, background, dataVersion, fingerprint(project, project.worksheets.find((w) => w.id === previewId)!)]) : null;
  const [preview, setPreview] = useState<{ key: string; url: string; text: Rendered["text"]; size: SizeId; format: "png" | "svg" } | { key: string; error: string } | null>(null);
  const [enlarged, setEnlarged] = useState(false);
  const enlargeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!previewKey || !previewId || !engine) return;
    let cancelled = false;
    let url: string | null = null;
    const t = setTimeout(async () => {
      try {
        const w = useWorkspace.getState().project!.worksheets.find((x) => x.id === previewId)!;
        // The proof is the chosen format itself, so an SVG is checked as the SVG that downloads.
        const fmt = format === "svg" ? "svg" : "png";
        const r = await renderWithText(useWorkspace.getState().project!, w, { format: fmt, size, scale: 1, source, method, transparent });
        if (cancelled) return;
        url = URL.createObjectURL(r.blob);
        setPreview({ key: previewKey, url, text: r.text, size, format: fmt });
      } catch (e) {
        if (!cancelled) setPreview({ key: previewKey, error: friendlyError(e) });
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
      if (url) setTimeout(() => URL.revokeObjectURL(url!), 2000);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey, engine]);
  const ready = preview && "url" in preview ? preview : null;
  const updating = !!previewId && !!preview && preview.key !== previewKey;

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

  const record = (w: Worksheet, fileName: string, hash: string) =>
    update((p) => {
      p.exports.push({ id: newId("exp"), worksheetId: w.id, at: Date.now(), format, fingerprint: fingerprint(p, w), resultHash: hash, fileName });
      p.exports = p.exports.slice(-200);
    });

  const run = async () => {
    const ws = project.worksheets.filter((w) => selected.has(w.id));
    setBusy("charts");
    let ok = 0;
    for (const w of ws) {
      try {
        const r = await renderOne(project, w, { format, size, scale, source, method, transparent });
        const name = fileNameFor(w, format);
        download(r.blob, name);
        record(w, name, r.resultHash);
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
      const r = await renderOne(project, w, { format: "png", size, scale, source, method, transparent });
      await navigator.clipboard.write([new ClipboardItem({ "image/png": r.blob })]);
      record(w, "(clipboard)", r.resultHash);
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
        // The worker writes the full table in its sandbox; the file downloads from a short-lived link.
        const fileName = `${ds.name.replace(/[^\w\-]+/g, "-")}${ds.cursor ? "-prepared" : ""}.${kind}`;
        const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}/export`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sql, format: kind, fileName }) });
        const out = (await res.json().catch(() => null)) as { url?: string; rowCount?: number; error?: string } | null;
        if (!res.ok || !out?.url) throw new Error(out?.error ?? "The export failed.");
        const a = document.createElement("a");
        a.href = out.url;
        a.download = fileName;
        a.click();
        toast.success(`Exported ${formatCount(out.rowCount ?? 0)} rows`);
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
      download(await exportProjectArchive(project, includeData), `${project.name.replace(/[^\w\-]+/g, "-")}.truefield`);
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

        <section className="hairline-over grid gap-0 overflow-hidden rounded-lg bg-canvas shadow-3 lg:grid-cols-[1fr_340px]">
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
              <div className="mt-4 grid justify-items-start gap-3">
                <p className="text-body-sm text-body">There are no charts yet. Build one in a sheet, then come back to export it.</p>
                {project.datasets[0] && (
                  <Button variant="secondary" size="sm" onClick={() => useWorkspace.getState().setView({ kind: "sheet", worksheetId: useWorkspace.getState().addWorksheet({ datasetId: project.datasets[0]!.id }) })}>
                    New sheet
                  </Button>
                )}
              </div>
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
            {previewId && (
              <figure className="mt-5" aria-labelledby="ex-preview-cap">
                <div
                  className="relative overflow-hidden rounded-md bg-canvas shadow-[inset_0_0_0_1px_var(--color-hairline)]"
                  // A transparent image is shown on a light checkerboard, the usual sign of "no background".
                  style={{ aspectRatio: `${SIZES[ready?.size ?? size].width} / ${SIZES[ready?.size ?? size].height}`, maxHeight: 360, ...(transparent ? { backgroundImage: "repeating-conic-gradient(#f0f0f0 0 25%, #ffffff 0 50%)", backgroundSize: "16px 16px" } : {}) }}
                >
                  {ready ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={ready.url} alt={describeImage(ready.text)} className="size-full object-contain" />
                  ) : preview && "error" in preview ? (
                    <p className="grid size-full place-items-center p-6 text-center text-body-sm text-body">{preview.error}</p>
                  ) : (
                    <p className="grid size-full place-items-center text-body-sm text-body">
                      <Loader2 className="size-4 animate-spin" aria-hidden />
                    </p>
                  )}
                  {updating && (
                    <span className="absolute left-2 top-2 inline-flex items-center gap-1.5 rounded-sm bg-canvas/95 px-2 py-1 text-caption text-body shadow-2" role="status">
                      <Loader2 className="size-3 animate-spin" aria-hidden /> Updating preview
                    </span>
                  )}
                </div>
                <figcaption id="ex-preview-cap" className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-caption text-body">
                  <span>
                    {ready?.format === "svg" ? "SVG proof" : "PNG proof"}, scaled to fit{selected.size > 1 ? " · first selected chart" : ""}
                    <span className="tabular font-mono"> · downloads at {fmtDims(SIZES[ready?.size ?? size], format, scale)}</span>
                  </span>
                  <Button ref={enlargeRef} variant="secondary" size="sm" disabled={!ready} onClick={() => setEnlarged(true)}>
                    <Maximize2 /> View full size
                  </Button>
                </figcaption>
                {ready && <PrintedText text={ready.text} />}
              </figure>
            )}
            {enlarged && ready && (
              <Dialog open onOpenChange={(o) => !o && setEnlarged(false)}>
                <DialogContent
                  className="max-w-[min(1680px,95vw)]"
                  onCloseAutoFocus={(e) => {
                    e.preventDefault();
                    enlargeRef.current?.focus();
                  }}
                >
                  <DialogHeader>
                    <DialogTitle>{ready.text.title}</DialogTitle>
                    <DialogDescription>
                      Actual size at 1×: {SIZES[ready.size].width} × {SIZES[ready.size].height} px. Scroll to see all of it.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="max-h-[75vh] overflow-auto rounded-sm shadow-hairline" tabIndex={0} aria-label="Full-size preview, scrollable">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={ready.url} alt={describeImage(ready.text)} width={SIZES[ready.size].width} height={SIZES[ready.size].height} className="max-w-none" />
                  </div>
                </DialogContent>
              </Dialog>
            )}
          </div>
          <div className="grid content-start gap-4 bg-canvas-soft p-5">
            <div className="grid grid-cols-2 gap-2">
              <div className="grid gap-1.5">
                <Label htmlFor="ex-format">Format</Label>
                <Select id="ex-format" value={format} onValueChange={(v) => setFormat(v as "png" | "svg")} options={[{ value: "png", label: "PNG image" }, { value: "svg", label: "SVG (vector)" }]} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ex-size">Size</Label>
                <Select id="ex-size" value={size} onValueChange={(v) => setSize(v as SizeId)} options={(Object.keys(SIZES) as SizeId[]).map((k) => ({ value: k, label: SIZES[k].label, hint: `${SIZES[k].width}×${SIZES[k].height}` }))} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="grid gap-1.5">
                <Label htmlFor="ex-bg">Background</Label>
                <Select id="ex-bg" value={background} onValueChange={(v) => setBackground(v as "white" | "transparent")} options={[{ value: "white", label: "White" }, { value: "transparent", label: "Transparent" }]} />
              </div>
              {format === "png" && (
                <div className="grid gap-1.5">
                  <Label htmlFor="ex-scale">Sharpness</Label>
                  <Select id="ex-scale" value={String(scale)} onValueChange={(v) => setScale(Number(v))} options={[{ value: "1", label: "Standard (1×)" }, { value: "2", label: "Sharp, for slides (2×)" }, { value: "3", label: "Print (3×)" }]} />
                </div>
              )}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ex-src">Source note</Label>
              <Input id="ex-src" aria-describedby="ex-src-hint" maxLength={SOURCE_MAX} value={source} onChange={(e) => setSource(e.target.value)} />
              <p id="ex-src-hint" className="flex justify-between gap-3 text-caption text-body">
                <span>Printed under the chart, e.g. &ldquo;Palmer Station LTER, 2007&ndash;2009&rdquo;.</span>
                {source.length > SOURCE_MAX * 0.8 && <span className="tabular shrink-0">{source.length}/{SOURCE_MAX}</span>}
              </p>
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
              <Button variant="secondary" disabled={selected.size !== 1 || !!busy || typeof ClipboardItem === "undefined"} onClick={copy} title="Copies a PNG image to paste into slides or documents">
                {busy === "copy" ? <Loader2 className="animate-spin" /> : <ClipboardCopy />} Copy PNG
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
            <p className="mt-1 text-body-sm text-body">One .truefield file with your steps, charts and story. Import it on any device from the Projects page.</p>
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
        <p className="text-caption text-body">{project.mode === "local" ? "Exports are made on this device." : "Exports are drawn in this browser from server results."} Nothing is shared or published.</p>
      </div>
    </div>
  );
}
