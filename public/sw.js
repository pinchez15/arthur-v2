// Arthur's service worker (PRD §7.1: local projects reopen offline).
// - Pages: network first, cached per URL, so any page opened on this device reopens offline.
// - Hashed build assets, DuckDB-Wasm bundles/extensions, fonts and samples: cache first.
// - API and RSC data: network only. A failed RSC fetch makes Next fall back to a full page
//   load, which the page cache then serves.
const VERSION = "arthur-v3";
const PAGES = `${VERSION}-pages`;
const ASSETS = `${VERSION}-assets`;
const ENGINE = ["/duckdb/duckdb-eh.wasm", "/duckdb/duckdb-browser-eh.worker.js", "/duckdb/empty.duckdb", "/duckdb/manifest.json"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(PAGES)
      // "/p/_shell" renders the workspace for any id; the page reads the id from the address bar.
      .then((c) => Promise.allSettled(["/", "/projects", "/p/_shell"].map((u) => c.add(new Request(u, { cache: "reload" })))))
      // The local engine is cached before this worker activates, so a project opened once reopens
      // offline even if the connection drops right after the first visit.
      .then(() => caches.open(ASSETS))
      .then((c) => Promise.allSettled(ENGINE.map((u) => c.add(new Request(u, { cache: "reload" })))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const isAsset = (url) =>
  url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/duckdb/") || url.pathname.startsWith("/samples/") || /\.(?:woff2?|svg|png|ico)$/.test(url.pathname);

async function networkFirstPage(request) {
  const cache = await caches.open(PAGES);
  try {
    const res = await fetch(request);
    if (res.ok && res.type === "basic") cache.put(request.url.split("#")[0], res.clone());
    return res;
  } catch {
    const url = new URL(request.url);
    const hit =
      (await cache.match(request.url.split("#")[0], { ignoreSearch: true })) ??
      (url.pathname.startsWith("/p/") ? await cache.match("/p/_shell") : await cache.match(url.pathname === "/" ? "/" : "/projects", { ignoreSearch: true }));
    return (
      hit ??
      new Response("<!doctype html><title>Offline</title><p style=\"font:16px system-ui;padding:2rem\">You're offline and this page hasn't been opened on this device yet. Local projects you've opened before still work.</p>", {
        headers: { "Content-Type": "text/html; charset=utf-8" },
        status: 503,
      })
    );
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.type === "basic") cache.put(request, res.clone());
  return res;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  if (request.headers.get("RSC") === "1" || url.searchParams.has("_rsc")) return;
  if (request.mode === "navigate") return event.respondWith(networkFirstPage(request));
  if (isAsset(url)) return event.respondWith(cacheFirst(request));
});
