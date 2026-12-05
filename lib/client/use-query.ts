"use client";
import { useEffect, useRef, useState } from "react";
import type { QueryResult } from "@/lib/engine/result";
import { useWorkspace } from "@/lib/store/workspace";

const cache = new Map<string, QueryResult>();
const MAX_CACHE = 200;

export interface QueryState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  /** ms the last run took */
  ms: number | null;
}

/** Runs `build()` → SQL on the active engine, cached by SQL text + data version. */
export function useSql(sql: string | null, opts: { untrusted?: boolean } = {}): QueryState<QueryResult> {
  const engine = useWorkspace((s) => s.engine);
  const version = useWorkspace((s) => s.dataVersion);
  const key = sql ? `${version}:${opts.untrusted ? "u" : "t"}:${sql}` : null;
  const [state, setState] = useState<QueryState<QueryResult>>(() => ({ data: key ? (cache.get(key) ?? null) : null, error: null, loading: !!key && !cache.has(key), ms: null }));
  const seq = useRef(0);
  useEffect(() => {
    if (!key || !sql || !engine) {
      setState({ data: null, error: null, loading: !!sql && !engine, ms: null });
      return;
    }
    const hit = cache.get(key);
    if (hit) {
      setState({ data: hit, error: null, loading: false, ms: 0 });
      return;
    }
    const my = ++seq.current;
    const ac = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    (opts.untrusted ? engine.queryUntrusted(sql, { signal: ac.signal }) : engine.query(sql, { signal: ac.signal })).then(
      (r) => {
        if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value!);
        cache.set(key, r);
        // What the screen shows is what an export draws (snapshotQuery), even after cache eviction.
        if (!opts.untrusted) pin(key, version, r);
        if (seq.current === my) setState({ data: r, error: null, loading: false, ms: r.ms ?? null });
      },
      (e: unknown) => {
        if (e instanceof DOMException && e.name === "AbortError") return;
        if (seq.current === my) setState({ data: null, error: friendlyError(e), loading: false, ms: null });
      },
    );
    return () => ac.abort();
  }, [key, sql, engine, opts.untrusted]);
  return state;
}

/** Async value hook for compiled things (compileDataset needs engine.describe). */
export function useAsync<T>(fn: (() => Promise<T>) | null, deps: unknown[]): QueryState<T> {
  const [state, setState] = useState<QueryState<T>>({ data: null, error: null, loading: !!fn, ms: null });
  const seq = useRef(0);
  useEffect(() => {
    if (!fn) {
      setState({ data: null, error: null, loading: false, ms: null });
      return;
    }
    const my = ++seq.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    fn().then(
      (d) => seq.current === my && setState({ data: d, error: null, loading: false, ms: null }),
      (e: unknown) => seq.current === my && setState({ data: null, error: friendlyError(e), loading: false, ms: null }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

export function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  const first = msg.split("\n")[0] ?? msg;
  return first
    .replace(/^(Binder|Parser|Conversion|Catalog|Invalid Input|Permission) Error: /, "")
    .replace(/^Error: /, "");
}

/**
 * The result the screen shows for this SQL, or a fresh run stored under the same key. Export uses
 * this so the image is drawn from the very result snapshot the sheet displayed, not a rerun.
 */
export async function snapshotQuery(sql: string): Promise<QueryResult> {
  const { engine, dataVersion } = useWorkspace.getState();
  const key = `${dataVersion}:t:${sql}`;
  // Results an export used are pinned for this data version, so the preview and every download
  // draw the same snapshot even if the screen's cache evicts it in between.
  if (pinnedVersion !== dataVersion) {
    pinned.clear();
    pinnedVersion = dataVersion;
  }
  const hit = pinned.get(key) ?? cache.get(key) ?? (await engine!.query(sql));
  pin(key, dataVersion, hit);
  return hit;
}
function pin(key: string, version: number, r: QueryResult) {
  if (pinnedVersion !== version) {
    pinned.clear();
    pinnedVersion = version;
  }
  if (!pinned.has(key)) pinned.set(key, r);
  if (pinned.size > 50) pinned.delete(pinned.keys().next().value!);
}
const pinned = new Map<string, QueryResult>();
let pinnedVersion = -1;

/** A short, stable hash of a result's rows (FNV-1a over its JSON): which numbers an image shows. */
export function resultHash(rows: unknown[]): string {
  const s = JSON.stringify(rows, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

export function clearQueryCache() {
  cache.clear();
  pinned.clear();
}
