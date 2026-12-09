// The MCP Apps view for render_chart: shown inline in Claude, ChatGPT and other hosts that support
// MCP Apps. One self-contained page (no CDN, no network): it shows the chart as the exported PNG,
// the story check, and asks the host to download the PNG or SVG. Text from the tool result is only
// ever set with textContent, never parsed as HTML.
export const CHART_VIEW_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Truefield chart</title>
<style>
  :root { color-scheme: light; --ink: #171717; --body: #4d4d4d; --hair: #ebebeb; --soft: #fafafa; --high: #b42318; --med: #8a5a00; --low: #4d4d4d; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--ink); background: #fff; }
  .wrap { padding: 12px; display: grid; gap: 12px; }
  .chart { width: 100%; height: auto; display: block; border-radius: 6px; box-shadow: 0 0 0 1px var(--hair); background: #fff; }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .score { font: 600 13px/1 ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; padding: 6px 8px; border-radius: 6px; background: var(--soft); box-shadow: 0 0 0 1px var(--hair); }
  .label { color: var(--body); }
  .spacer { flex: 1; }
  button { font: 500 13px/1 system-ui, sans-serif; color: var(--ink); background: #fff; border: 0; border-radius: 6px; padding: 8px 10px; box-shadow: 0 0 0 1px var(--hair); cursor: pointer; }
  button:hover { background: var(--soft); }
  button:focus-visible { outline: 2px solid #0a72ef; outline-offset: 2px; }
  ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 8px; }
  li { padding: 10px 12px; border-radius: 6px; background: var(--soft); box-shadow: 0 0 0 1px var(--hair); }
  .sev { font: 600 11px/1 ui-monospace, Menlo, monospace; text-transform: uppercase; letter-spacing: .04em; margin-right: 6px; }
  .sev.high { color: var(--high); } .sev.medium { color: var(--med); } .sev.low { color: var(--low); }
  .fix { display: block; margin-top: 4px; color: var(--body); }
  .muted { color: var(--body); font-size: 13px; }
  .status { color: var(--body); padding: 24px 12px; text-align: center; }
</style>
</head>
<body>
<div class="wrap">
  <p class="status" id="status">Drawing the chart…</p>
  <img class="chart" id="chart" alt="" hidden>
  <div class="bar" id="bar" hidden>
    <span class="score" id="score"></span>
    <span class="label">story check</span>
    <span class="spacer"></span>
    <button type="button" id="png">Download PNG</button>
    <button type="button" id="svg">Download SVG</button>
  </div>
  <p class="muted" id="msg" hidden></p>
  <ul id="findings"></ul>
</div>
<script>
(function () {
  var nextId = 1, pending = {}, files = null;
  var $ = function (id) { return document.getElementById(id); };
  function send(msg) { window.parent.postMessage(msg, "*"); }
  function request(method, params) {
    var id = nextId++;
    return new Promise(function (resolve, reject) {
      pending[id] = { resolve: resolve, reject: reject };
      send({ jsonrpc: "2.0", id: id, method: method, params: params });
    });
  }
  function notify(method, params) { send({ jsonrpc: "2.0", method: method, params: params || {} }); }
  function resize() { notify("ui/notifications/size-changed", { height: Math.ceil(document.documentElement.scrollHeight) }); }

  function show(result) {
    var meta = result._meta || {}, data = result.structuredContent || {};
    if (result.isError) {
      $("status").textContent = (result.content && result.content[0] && result.content[0].text) || "The chart couldn't be drawn.";
      return resize();
    }
    var img = (result.content || []).filter(function (c) { return c.type === "image"; })[0];
    var png = meta["truefield/png"] || (img && img.data);
    if (!png) return;
    files = { png: png, svg: meta["truefield/svg"] || null, name: meta["truefield/file"] || "chart" };
    var el = $("chart");
    el.src = "data:image/png;base64," + png;
    el.alt = data.title || "Chart";
    el.hidden = false;
    $("status").hidden = true;
    $("bar").hidden = false;
    $("svg").hidden = !files.svg;
    $("score").textContent = (typeof data.score === "number" ? data.score : "–") + "/100";
    var list = $("findings");
    list.textContent = "";
    (data.findings || []).forEach(function (f) {
      var li = document.createElement("li");
      var sev = document.createElement("span");
      sev.className = "sev " + f.severity;
      sev.textContent = f.severity;
      li.appendChild(sev);
      li.appendChild(document.createTextNode(f.message));
      var fix = document.createElement("span");
      fix.className = "fix";
      fix.textContent = f.fix;
      li.appendChild(fix);
      list.appendChild(li);
    });
    el.onload = resize;
    resize();
  }

  function download(kind) {
    if (!files) return;
    var isPng = kind === "png";
    var resource = isPng
      ? { uri: "file:///" + files.name + ".png", mimeType: "image/png", blob: files.png }
      : { uri: "file:///" + files.name + ".svg", mimeType: "image/svg+xml", text: files.svg };
    request("ui/download-file", { contents: [{ type: "resource", resource: resource }] }).then(function (r) {
      if (r && r.isError) fallback();
    }, fallback);
  }
  function fallback() {
    var m = $("msg");
    m.hidden = false;
    m.textContent = "This app can't download files from here. Right-click the chart and choose Save image, or ask for the chart again in the Truefield web app.";
    resize();
  }
  $("png").onclick = function () { download("png"); };
  $("svg").onclick = function () { download("svg"); };

  window.addEventListener("message", function (e) {
    var m = e.data;
    if (!m || m.jsonrpc !== "2.0") return;
    if (m.id != null && pending[m.id] && (m.result !== undefined || m.error)) {
      var p = pending[m.id]; delete pending[m.id];
      return m.error ? p.reject(m.error) : p.resolve(m.result);
    }
    if (m.method === "ui/notifications/tool-result") return show(m.params || {});
    if (m.method === "ui/notifications/tool-cancelled") { $("status").textContent = "The chart was cancelled."; return resize(); }
    if (m.method === "ui/resource-teardown" || m.method === "ping") return send({ jsonrpc: "2.0", id: m.id, result: {} });
    if (m.id != null && m.method) send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } });
  });

  request("ui/initialize", { appInfo: { name: "Truefield chart", version: "1.0.0" }, appCapabilities: {}, protocolVersion: "2026-01-26" })
    .then(function () { notify("ui/notifications/initialized"); resize(); }, function () { resize(); });
})();
</script>
</body>
</html>`;
