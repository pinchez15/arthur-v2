"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, FileUp, Info, Loader2, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { useWorkspace } from "@/lib/store/workspace";
import { formatOf } from "@/lib/engine/ingest";
import { COMMON_NULLS, ContentChangedError, detectNullMarkers, discardStaged, importLocalFile, type Staged } from "@/lib/client/import";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { friendlyError } from "@/lib/client/use-query";
import type { ColumnType, ImportOptions } from "@/lib/model/schema";
import type { QueryResult } from "@/lib/engine/result";
import { TYPE_LABEL } from "@/lib/query/types";
import { cn, formatBytes } from "@/lib/utils";
import { ServerUpload } from "./server-upload";
import { getPreviewEngine, type BrowserEngine } from "@/lib/engine/browser/duckdb";

const LOCAL_COPY_DEFAULT_LIMIT = 500 * 1024 ** 2; // decision D5
const TYPE_OPTIONS: ColumnType[] = ["VARCHAR", "BIGINT", "DOUBLE", "BOOLEAN", "DATE", "TIMESTAMP"];

let handedOff: File | null = null;
/** Lets another screen's file picker pass its file straight into the import preview. */
export const handOffFile = (f: File) => void (handedOff = f);
const takeHandOff = () => {
  const f = handedOff;
  handedOff = null;
  return f;
};

export interface ReviewedFile {
  file: File;
  options: ImportOptions;
  name: string;
}

export function AddDataView() {
  const mode = useWorkspace((s) => s.project?.mode);
  const [reviewed, setReviewed] = useState<ReviewedFile | null>(null);
  if (mode !== "server") return <LocalImport />;
  // Server projects get the same preview and options, read in this browser, before the consent step.
  return reviewed ? <ServerUpload reviewed={reviewed} onBack={() => setReviewed(null)} /> : <LocalImport onServerContinue={setReviewed} />;
}

export function LocalImport({ relinkSourceId, onServerContinue }: { relinkSourceId?: string; onServerContinue?: (r: ReviewedFile) => void } = {}) {
  const server = !!onServerContinue;
  const workspaceEngine = useWorkspace((s) => s.engine);
  const [previewEngine, setPreviewEngine] = useState<{ preview?: BrowserEngine["preview"] } | null>(null);
  useEffect(() => {
    if (server) getPreviewEngine().then(setPreviewEngine, (e) => setPreviewError(friendlyError(e)));
  }, [server]);
  const engine = server ? previewEngine : workspaceEngine;
  const project = useWorkspace((s) => s.project)!;
  const setView = useWorkspace((s) => s.setView);
  const relink = relinkSourceId ? project.sources.find((s) => s.id === relinkSourceId) : undefined;
  const [file, setFile] = useState<File | null>(null);
  const [opts, setOpts] = useState<ImportOptions>(relink?.options ?? { format: "csv", header: true, types: {}, nullValues: [] });
  const [name, setName] = useState(relink?.name ?? "");
  const [store, setStore] = useState(true);
  const [preview, setPreview] = useState<QueryResult | null>(null);
  // The file and settings the shown preview was made from; Import needs them to match the current ones.
  const [previewFor, setPreviewFor] = useState<string | null>(null);
  // Whether columns continue past the right edge of the preview, for the fade and the cue.
  const scroller = useRef<HTMLDivElement>(null);
  const [moreRight, setMoreRight] = useState(false);
  const measureScroll = useCallback(() => {
    const el = scroller.current;
    setMoreRight(!!el && el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    measureScroll();
    const ro = new ResizeObserver(measureScroll);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [preview, measureScroll]);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  // Blank markers are detected once per file; after that the student's choices stand.
  const detectedFor = useRef<File | null>(null);
  const [importing, setImporting] = useState<{ started: number } | null>(null);
  // A file picked on another screen (first run) opens here directly.
  useEffect(() => {
    const f = takeHandOff();
    if (f) pick(f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [drag, setDrag] = useState(false);
  const reduceMotion = useReducedMotion();
  const [now, setNow] = useState(Date.now());

  const pick = useCallback(
    (f: File) => {
      const fmt = formatOf(f.name);
      if (!fmt) {
        toast.error(`Truefield can't read “${f.name}”. Use CSV, TSV, Excel (.xlsx), Parquet or JSON.`);
        return;
      }
      setFile(f);
      if (!relink) setName(f.name.replace(/\.[^.]+$/, ""));
      setStore(f.size < LOCAL_COPY_DEFAULT_LIMIT);
      setOpts((o) => ({ ...o, format: fmt, types: relink ? o.types : {}, nullValues: relink ? o.nullValues : [] }));
    },
    [relink],
  );

  const settingsKey = file ? JSON.stringify([file.name, file.size, file.lastModified, opts]) : "";

  // Re-run the preview whenever the file or options change.
  useEffect(() => {
    if (!file || !engine?.preview) return;
    let cancel = false;
    const key = settingsKey;
    setPreviewing(true);
    setPreviewError(null);
    engine
      .preview(file, opts)
      .then((r) => {
        if (cancel) return;
        setPreview(r);
        setPreviewFor(key);
        // First preview: offer detected null markers like NA.
        if (detectedFor.current !== file && !relink) {
          detectedFor.current = file;
          const found = detectNullMarkers(r.rows);
          if (found.length) setOpts((o) => ({ ...o, nullValues: found }));
        }
      })
      .catch((e: unknown) => !cancel && (setPreview(null), setPreviewError(friendlyError(e))))
      .finally(() => !cancel && setPreviewing(false));
    return () => {
      cancel = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, engine, opts.format, opts.delimiter, opts.header, opts.dateFormat, JSON.stringify(opts.types), JSON.stringify(opts.nullValues), opts.sheet]);

  useEffect(() => {
    if (!importing) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [importing]);

  const [staged, setStaged] = useState<Staged | null>(null);
  const backOut = () => {
    if (staged) void discardStaged(staged);
    setStaged(null);
  };
  const doImport = async (accept?: Staged) => {
    if (!file) return;
    if (onServerContinue) return onServerContinue({ file, options: opts, name: name.trim() || file.name });
    setStaged(null);
    setImporting({ started: Date.now() });
    try {
      const { datasetId, contentChanged } = await importLocalFile(file, opts, { name: name.trim() || file.name, stored: store, replaceSourceId: relink?.id, accept });
      // The profile that opens next is the confirmation; a toast would cover it.
      if (relink && contentChanged)
        toast.warning(`Relinked ${relink.name}, but this file's contents differ from the original. Your steps and charts now use the new data; check the profile and your charts.`, { duration: 10_000 });
      else if (relink) toast.success(`Relinked ${relink.name}: the same file as before`);
      setView({ kind: "data", datasetId, tab: "profile" });
    } catch (e) {
      // A different file with the same columns: ask before the steps and charts switch to it.
      if (e instanceof ContentChangedError) setStaged(e.staged);
      else toast.error(friendlyError(e), { duration: 8000 });
    } finally {
      setImporting(null);
    }
  };
  const changedDialog = relink && (
    <Dialog open={!!staged} onOpenChange={(o) => !o && backOut()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Use a different file for {relink.name}?</DialogTitle>
          <DialogDescription>
            {file?.name} has the columns your steps and charts need, but its contents aren&rsquo;t the same as {relink.fileName}. If you continue, every cleaning step and chart that uses {relink.name} will show this file&rsquo;s data. Story points keep the version they were saved with and say the data changed.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={backOut}>
            Choose another file
          </Button>
          <Button variant="primary" onClick={() => staged && void doImport(staged)}>
            Use this file
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  const setType = (col: string, t: string) =>
    setOpts((o) => {
      const types = { ...o.types };
      if (t === "auto") delete types[col];
      else types[col] = t as ColumnType;
      return { ...o, types };
    });

  const isText = opts.format === "csv" || opts.format === "tsv";
  const blankCount = useMemo(() => preview?.rows.reduce((a, r) => a + r.filter((v) => v === null).length, 0) ?? 0, [preview]);

  if (!file)
    return (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto max-w-[760px] px-8 py-10">
          <p className="eyebrow">{relink ? "Relink source" : server ? "Add data · Server project" : "Add data"}</p>
          <h1 className="mt-2 text-display-lg">{relink ? `Find ${relink.fileName} again.` : "Choose a file."}</h1>
          {relink && <p className="mt-2 text-body-sm text-body">This source&rsquo;s stored copy is gone. Pick the same file and your cleaning steps and charts will reconnect to it.</p>}
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              const f = e.dataTransfer.files[0];
              if (f) pick(f);
            }}
            className={cn(
              "mt-8 flex cursor-pointer flex-col items-center justify-center gap-3 rounded-lg bg-canvas px-6 py-16 text-center shadow-[inset_0_0_0_1px_var(--color-hairline-strong)] transition-shadow",
              drag ? "shadow-[inset_0_0_0_2px_var(--color-link)]" : "hover:shadow-[inset_0_0_0_1px_var(--color-ink)] has-[:focus-visible]:shadow-[inset_0_0_0_2px_var(--color-link)]",
            )}
          >
            <span className="inline-flex size-10 items-center justify-center rounded-md bg-canvas-soft-2 shadow-hairline">
              <FileUp className="size-5" />
            </span>
            <span className="text-body-md font-medium">Drop a file here, or click to browse</span>
            <span className="font-mono text-caption text-body">CSV · TSV · XLSX · Parquet · JSON — {server ? "previewed in your browser; uploaded only after you confirm" : "read in your browser, never uploaded"}</span>
            <input type="file" className="sr-only" accept=".csv,.tsv,.txt,.tab,.xlsx,.parquet,.pq,.json,.jsonl,.ndjson" onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
          </label>
        </div>
      </div>
    );

  const elapsed = importing ? Math.round((now - importing.started) / 1000) : 0;

  return (
    <div className="flex h-full flex-col">
      {changedDialog}
      <div className="flex items-center gap-3 border-b border-hairline bg-canvas px-6 py-3">
        <FileUp className="size-4 text-body" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-body-sm font-medium">{file.name}</p>
          <p className="font-mono text-caption text-body">
            {formatBytes(file.size)} · preview of the first {preview?.rows.length ?? "…"} rows · {server ? "nothing uploaded yet" : "nothing stored yet"}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => (setFile(null), setPreview(null))} disabled={!!importing}>
          <X /> Choose another file
        </Button>
        <Button variant="primary" size="sm" onClick={() => void doImport()} disabled={!preview || previewFor !== settingsKey || !!previewError || !!importing} title={previewFor !== settingsKey ? "Updating the preview…" : undefined}>
          {importing ? <Loader2 className="animate-spin" /> : null}
          {importing ? `Importing… ${elapsed}s` : relink ? "Relink" : server ? "Review upload" : "Import"}
        </Button>
      </div>
      <AnimatePresence>
        {importing && (
          <motion.div initial={{ height: 0 }} animate={{ height: 2 }} exit={{ height: 0 }} className="relative overflow-hidden bg-canvas-soft-2" role="progressbar" aria-label="Importing" aria-valuetext={`${elapsed} seconds elapsed`}>
            {reduceMotion ? <div className="absolute inset-0 bg-link/40" /> : <motion.div className="absolute inset-y-0 w-1/3 bg-link" animate={{ x: ["-100%", "300%"] }} transition={{ repeat: Infinity, duration: 1.2, ease: "easeInOut" }} />}
          </motion.div>
        )}
      </AnimatePresence>
      <div className="flex min-h-0 flex-1">
        <aside className="w-72 shrink-0 overflow-y-auto border-r border-hairline bg-canvas p-5">
          <div className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="ds-name">Dataset name</Label>
              <Input id="ds-name" value={name} onChange={(e) => setName(e.target.value)} disabled={!!relink} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="fmt">Format</Label>
              <Select
                id="fmt"
                value={opts.format}
                onValueChange={(v) => setOpts((o) => ({ ...o, format: v as ImportOptions["format"] }))}
                options={[
                  { value: "csv", label: "CSV" },
                  { value: "tsv", label: "TSV" },
                  { value: "xlsx", label: "Excel (.xlsx)" },
                  { value: "parquet", label: "Parquet" },
                  { value: "json", label: "JSON" },
                ]}
              />
            </div>
            {isText && (
              <>
                <div className="grid gap-1.5">
                  <Label htmlFor="delim">Separator</Label>
                  <Select
                    id="delim"
                    value={opts.delimiter ?? "auto"}
                    onValueChange={(v) => setOpts((o) => ({ ...o, delimiter: v === "auto" ? undefined : v }))}
                    options={[
                      { value: "auto", label: "Detect automatically" },
                      { value: ",", label: "Comma", hint: "," },
                      { value: ";", label: "Semicolon", hint: ";" },
                      { value: "\t", label: "Tab", hint: "\\t" },
                      { value: "|", label: "Pipe", hint: "|" },
                    ]}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="datefmt">Dates written as</Label>
                  <Select
                    id="datefmt"
                    value={opts.dateFormat ?? "auto"}
                    onValueChange={(v) => setOpts((o) => ({ ...o, dateFormat: v === "auto" ? undefined : v }))}
                    options={[
                      { value: "auto", label: "Detect automatically" },
                      { value: "%d/%m/%Y", label: "Day first", hint: "31/12/2026" },
                      { value: "%m/%d/%Y", label: "Month first", hint: "12/31/2026" },
                      { value: "%Y-%m-%d", label: "Year first", hint: "2026-12-31" },
                    ]}
                  />
                </div>
              </>
            )}
            {opts.format !== "parquet" && opts.format !== "json" && (
              <label className="flex items-center justify-between gap-3">
                <span className="text-body-sm">First row is column names</span>
                <Switch checked={opts.header} onCheckedChange={(v) => setOpts((o) => ({ ...o, header: v }))} />
              </label>
            )}
            {isText && (
              <div className="grid gap-1.5">
                <span className="text-body-sm font-medium">Treat as blank</span>
                <div className="flex flex-wrap gap-1.5">
                  {COMMON_NULLS.slice(0, 6).map((n) => {
                    const on = opts.nullValues.includes(n);
                    return (
                      <button
                        key={n}
                        aria-pressed={on}
                        onClick={() => setOpts((o) => ({ ...o, nullValues: on ? o.nullValues.filter((x) => x !== n) : [...o.nullValues, n].slice(0, 8) }))}
                        className={cn("h-6 rounded-xs px-2 font-mono text-caption transition-colors", on ? "bg-ink text-white" : "bg-canvas-soft-2 text-body shadow-hairline hover:text-ink")}
                      >
                        {n}
                      </button>
                    );
                  })}
                </div>
                <p className="text-caption text-body">Empty cells are always blank.</p>
              </div>
            )}
            {!server && (
            <div className="rounded-md bg-canvas-soft p-3 shadow-hairline">
              <label className="flex items-center justify-between gap-3">
                <span className="text-body-sm font-medium">Keep a copy in this browser</span>
                <Switch checked={store} onCheckedChange={setStore} />
              </label>
              <p className="mt-1.5 text-caption text-body">
                {store ? "Reopen this project later without finding the file again. Stored only on this device." : "Data is kept until you close this tab. Next time you'll be asked to pick the file again."}
              </p>
            </div>
            )}
          </div>
        </aside>
        <section className="min-w-0 flex-1 overflow-auto bg-canvas-soft">
          {previewError ? (
            <div className="m-6 flex items-start gap-3 rounded-md bg-error-soft/50 p-4 text-body-sm text-error-deep shadow-hairline" role="alert">
              <Info className="mt-0.5 size-4 shrink-0" />
              <div>
                <p className="font-medium">This file couldn&rsquo;t be read with these settings.</p>
                <p className="mt-1 text-ink/80">{previewError}</p>
                {Object.keys(opts.types).length > 0 && (
                  <Button variant="secondary" size="sm" className="mt-3" onClick={() => setOpts((o) => ({ ...o, types: {} }))}>
                    <RotateCcw /> Reset column types
                  </Button>
                )}
              </div>
            </div>
          ) : !preview ? (
            <div className="flex h-full items-center justify-center gap-2 text-body-sm text-body">
              <Loader2 className="size-4 animate-spin" /> Reading a preview…
            </div>
          ) : (
            <div className="p-4">
              <div className="mb-3 flex flex-wrap items-center gap-2 text-caption text-body">
                <Info className="size-3.5 shrink-0" />
                <span className="min-w-0 flex-1">Check each column&rsquo;s type. Change it here if Truefield guessed wrong, e.g. codes like &ldquo;042&rdquo; that should stay text.</span>
                <span className="font-mono text-caption text-body">First {preview.rows.length.toLocaleString()} rows · {preview.columns.length} columns</span>
                {blankCount > 0 && <Badge tone="neutral">{blankCount} blank cells in these rows</Badge>}
                {previewing && <Loader2 className="size-3.5 animate-spin" />}
              </div>
              <div className="hairline-over relative overflow-hidden rounded-md bg-canvas shadow-2">
                <div ref={scroller} onScroll={measureScroll} className="overflow-x-auto outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--color-link)]" tabIndex={0} role="region" aria-label="Preview rows. Scroll sideways to see every column.">
                <table className="w-full border-collapse text-body-sm">
                  <thead className="sticky top-0 bg-canvas">
                    <tr>
                      {preview.columns.map((c) => (
                        <th key={c.name} className="min-w-[140px] border-b border-r border-hairline px-2 py-2 text-left align-top font-normal last:border-r-0">
                          <div className="truncate px-1 font-mono text-caption font-medium text-ink" title={c.name}>
                            {c.name}
                          </div>
                          <Select
                            size="sm"
                            className="mt-1.5 h-7 w-full justify-between whitespace-nowrap border-transparent bg-canvas-soft-2 text-left font-mono text-caption"
                            aria-label={`Type for ${c.name}`}
                            value={opts.types[c.name] ?? "auto"}
                            onValueChange={(v) => setType(c.name, v)}
                            options={[{ value: "auto", label: `${TYPE_LABEL[c.type]} (detected)` }, ...TYPE_OPTIONS.map((t) => ({ value: t, label: TYPE_LABEL[t] }))]}
                          />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((r, i) => (
                      <tr key={i} className="even:bg-canvas-soft/60">
                        {r.map((v, j) => (
                          <td key={j} className={cn("min-w-[72px] max-w-[260px] whitespace-normal break-words border-r border-hairline px-3 py-1.5 align-top last:border-r-0", typeof v === "number" && "tabular text-right font-mono text-caption")}>
                            {v === null ? <span className="font-mono text-caption text-body">blank</span> : String(v)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
                {moreRight && <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-canvas to-transparent" />}
              </div>
              {moreRight && (
                <p className="mt-2 flex items-center justify-end gap-1 text-caption text-body">
                  More columns to the right. Scroll the table sideways, or focus it and use the arrow keys. <ArrowRight className="size-3.5" aria-hidden />
                </p>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
