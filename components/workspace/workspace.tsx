"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Wordmark } from "@/components/brand/wordmark";
import { loadLocal, saveLocal, dbNameFor } from "@/lib/store/local";
import { setSaveHandler, useWorkspace } from "@/lib/store/workspace";
import { getBrowserEngine } from "@/lib/engine/browser/duckdb";
import { serverEngine, loadServerProject, saveServerProject } from "@/lib/client/server";
import type { Engine } from "@/lib/engine/engine";
import type { Project } from "@/lib/model/schema";
import { Shell } from "./shell";
import { clearQueryCache } from "@/lib/client/use-query";
import { addSampleDataset } from "./samples";

export function Workspace({ id: routeId }: { id: string }) {
  const params = useSearchParams();
  // Offline, the service worker may serve the cached shell of another project; the address bar is
  // the source of truth for which project to open.
  const id = typeof window === "undefined" ? routeId : (decodeURIComponent(location.pathname.split("/")[2] ?? "") || routeId);
  const project = useWorkspace((s) => s.project);
  const setProject = useWorkspace((s) => s.setProject);
  const setEngine = useWorkspace((s) => s.setEngine);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    clearQueryCache();
    (async () => {
      let p: Project | null = await loadLocal(id).catch((e: unknown) => {
        throw e;
      });
      let engine: Engine;
      if (p) {
        setSaveHandler(saveLocal);
        setProject(p);
        const be = await getBrowserEngine(dbNameFor(p.id));
        engine = {
          mode: "local",
          query: be.query,
          queryUntrusted: be.queryUntrusted,
          describe: async (sql) => (await be.query(`SELECT * FROM (${sql}) LIMIT 0`)).columns,
          preview: be.preview,
          importFile: be.importFile,
          dropTable: be.dropTable,
          replaceTable: be.replaceTable,
          hasTable: be.hasTable,
          persistent: be.persistent,
        };
        // A source whose table is gone (site data cleared, or not stored) needs relinking (PRD §7.1).
        const missing: string[] = [];
        for (const s of p.sources) if (s.status === "ready" && !(await be.hasTable(s.table))) missing.push(s.id);
        if (missing.length) {
          p = { ...p, sources: p.sources.map((s) => (missing.includes(s.id) ? { ...s, status: "missing" as const } : s)) };
          setProject(p);
        }
        // The saved manifest is the record of what exists: a table it doesn't name (an import or
        // relink that crashed before the manifest saved) is dropped, so space isn't held by orphans.
        const known = new Set(p.sources.map((s) => s.table));
        const tables = await be.query("SELECT table_name FROM duckdb_tables() WHERE NOT temporary AND starts_with(table_name, 'src_')").catch(() => null);
        for (const [t] of tables?.rows ?? []) if (typeof t === "string" && !known.has(t)) await be.dropTable(t).catch(() => {});
      } else {
        const sp = await loadServerProject(id);
        if (!sp) throw new Error("This project doesn't exist on this device or in your account.");
        p = sp.project;
        setSaveHandler((proj) => saveServerProject(proj));
        setProject(p);
        engine = serverEngine(p.id);
      }
      if (cancelled) return;
      // Handy for diagnosing performance from the browser console; exposes nothing beyond this tab's own data.
      (globalThis as unknown as { __arthurEngine?: Engine }).__arthurEngine = engine;
      setEngine(engine);
      const sample = params.get("sample");
      if (sample) {
        history.replaceState(null, "", location.pathname);
        if (p.sources.length === 0) await addSampleDataset(sample);
      }
    })().catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
      setSaveHandler(null);
      setProject(null);
      setEngine(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (error)
    return (
      <div className="grid min-h-dvh place-items-center bg-canvas-soft p-6">
        <div className="max-w-md rounded-lg bg-canvas p-8 shadow-4">
          <AlertTriangle className="size-5 text-warning-deep" />
          <h1 className="mt-4 text-display-sm">This project couldn&rsquo;t be opened.</h1>
          <p className="mt-2 text-body-sm text-body">{error}</p>
          <Button asChild variant="primary" className="mt-6">
            <Link href="/projects">Back to projects</Link>
          </Button>
        </div>
      </div>
    );
  if (!project)
    return (
      <div className="grid min-h-dvh place-items-center bg-canvas-soft">
        <div className="flex flex-col items-center gap-4">
          <Wordmark />
          <p className="flex items-center gap-2 text-body-sm text-body">
            <Loader2 className="size-4 animate-spin" /> Opening project…
          </p>
        </div>
      </div>
    );
  return <Shell />;
}

