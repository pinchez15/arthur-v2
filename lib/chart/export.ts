// Chart export (PRD §7.8): PNG/SVG at slide/document sizes, optional source + method footer drawn
// into the image, and a fingerprint so stale exports can be detected after data or chart changes.
import type { Project, Worksheet } from "@/lib/model/schema";
import type { ChartQuery } from "@/lib/query/chart";
import { describeFilter } from "@/lib/query/chart";

export const SIZES = {
  slide: { label: "Slide 16:9", width: 1600, height: 900 },
  doc: { label: "Document", width: 1200, height: 800 },
  square: { label: "Square", width: 1080, height: 1080 },
  narrow: { label: "Half slide", width: 800, height: 900 },
} as const;
export type SizeId = keyof typeof SIZES;

/** Stable hash of everything that determines a chart's pixels. Different => the export is stale. */
export function fingerprint(project: Project, w: Worksheet): string {
  const ds = project.datasets.find((d) => d.id === w.datasetId);
  const deps = new Set<string>();
  const walk = (id: string) => {
    const d = project.datasets.find((x) => x.id === id);
    if (!d || deps.has(id)) return;
    deps.add(id);
    if (d.base.kind === "join") (walk(d.base.left), walk(d.base.right));
    if (d.base.kind === "union") d.base.inputs.forEach(walk);
  };
  if (ds) walk(ds.id);
  const datasets = project.datasets.filter((d) => deps.has(d.id)).map((d) => [d.id, d.base, d.steps.slice(0, d.cursor), d.calcFields]);
  const sources = project.sources.map((s) => [s.id, s.version, s.sha256 ?? s.size]);
  const { name: _n, notes: _no, updatedAt: _u, createdAt: _c, ...def } = w;
  return fnv(JSON.stringify([def, datasets, sources]));
}

function fnv(s: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822519);
  }
  return ((h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0")).slice(0, 16);
}

export function footerLines(project: Project, w: Worksheet, q: ChartQuery, opts: { source: string; method: boolean }): string[] {
  const lines: string[] = [];
  if (opts.source.trim()) lines.push(`Source: ${opts.source.trim()}`);
  if (opts.method) {
    const ds = project.datasets.find((d) => d.id === w.datasetId);
    const bits: string[] = [];
    if (q.labels.aggregation) bits.push(q.labels.aggregation);
    if (w.filters.length) bits.push(`Filtered: ${w.filters.map(describeFilter).join("; ")}`);
    if (ds && ds.cursor > 0) bits.push(`${ds.cursor} cleaning step${ds.cursor === 1 ? "" : "s"} applied`);
    if (bits.length) lines.push(bits.join(" · "));
  }
  return lines;
}

export function fileNameFor(w: Worksheet, ext: string) {
  const base = (w.format.title?.trim() || w.name).replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").toLowerCase().slice(0, 80) || "chart";
  return `${base}.${ext}`;
}

/**
 * Text scale for an exported image. Chart text is set for an ~800 px wide screen; a 1600 px slide
 * needs twice that to read the same once it's shrunk onto a projected slide or a page.
 */
export const textScale = (width: number) => Math.min(2, Math.max(1.15, width / 800));

const FOOT_FAMILY = "'Geist Variable', Geist, system-ui, sans-serif";
const FOOT = (t: number) => ({ font: 13 * t, line: 20 * t, pad: 16 * t });

export type Measure = (text: string, fontPx: number) => number;

/**
 * A deliberately generous per-glyph width estimate (in em) for when no canvas is available. It
 * over-estimates wide glyphs (W, M, CJK) so wrapped lines never run past the edge.
 */
export const estimateWidth: Measure = (text, fontPx) => {
  let em = 0;
  for (const ch of text) {
    if (/[\u2E80-\uFFEF]/.test(ch)) em += 1.05;
    else if (/[WMm@%&—]/.test(ch)) em += 0.95;
    else if (/[A-Z]/.test(ch)) em += 0.74;
    else if (/[0-9]/.test(ch)) em += 0.62;
    else if (/[ijlI.,:;'!|\s]/.test(ch)) em += 0.32;
    else em += 0.6;
  }
  return em * fontPx;
};

/** Measures with the footer's real font in this browser (after it has loaded), with a small margin. */
export async function canvasMeasure(): Promise<Measure> {
  if (typeof OffscreenCanvas === "undefined") return estimateWidth;
  await document.fonts?.load(`13px ${FOOT_FAMILY}`).catch(() => undefined);
  const ctx = new OffscreenCanvas(1, 1).getContext("2d");
  if (!ctx) return estimateWidth;
  return (text, px) => {
    ctx.font = `${px}px ${FOOT_FAMILY}`;
    return ctx.measureText(text).width * 1.02;
  };
}

/** At most a quarter of the image goes to the footer; the chart keeps the rest. */
export const maxFooterLines = (height: number, t = 1) => Math.max(1, Math.floor((height * 0.25 - FOOT(t).pad) / FOOT(t).line));

/**
 * Wraps footer lines to the image width by measured text width, breaking long words by glyph.
 * Lines beyond the footer's share of the height are cut and the last one ends with an ellipsis.
 */
export function wrapFooter(lines: string[], o: { width: number; height?: number; t?: number; measure?: Measure }): string[] {
  const t = o.t ?? 1;
  const f = FOOT(t);
  const avail = o.width - f.pad * 2;
  const m = o.measure ?? estimateWidth;
  const fits = (s: string) => m(s, f.font) <= avail;
  const out: string[] = [];
  for (const line of lines) {
    let cur = "";
    for (const word of line.split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${word}` : word;
      if (fits(next)) {
        cur = next;
        continue;
      }
      // A word wider than a whole line continues the current line and breaks by glyph;
      // otherwise the word starts a new line.
      let rest = word;
      if (!fits(word)) rest = next;
      else if (cur) out.push(cur);
      cur = "";
      while (!fits(rest)) {
        let k = 1;
        const chars = [...rest];
        while (k < chars.length && fits(chars.slice(0, k + 1).join(""))) k++;
        out.push(chars.slice(0, k).join(""));
        rest = chars.slice(k).join("");
      }
      cur = rest;
    }
    if (cur) out.push(cur);
  }
  const max = o.height ? maxFooterLines(o.height, t) : Infinity;
  if (out.length <= max) return out;
  const kept = out.slice(0, max);
  let last = kept[max - 1]!;
  while (last && !fits(`${last}…`)) last = [...last].slice(0, -1).join("");
  kept[max - 1] = `${last.trimEnd()}…`;
  return kept;
}

/** Pixels the footer adds under the chart (at 1× pixel ratio); the chart is drawn shorter by exactly this much. */
export const footerHeight = (lines: string[], t = 1) => (lines.length ? Math.round(FOOT(t).pad + lines.length * FOOT(t).line) : 0);

export async function withFooterPng(png: Blob, lines: string[], scale: number, t = 1, transparent = false): Promise<Blob> {
  if (!lines.length) return png;
  const img = await createImageBitmap(png);
  const f = FOOT(t);
  const h = img.height + footerHeight(lines, t) * scale;
  const canvas = new OffscreenCanvas(img.width, h);
  const ctx = canvas.getContext("2d")!;
  if (!transparent) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, img.width, h);
  }
  ctx.drawImage(img, 0, 0);
  const pad = f.pad * scale;
  ctx.fillStyle = "#e5e5e5";
  ctx.fillRect(pad, img.height + pad / 2, img.width - pad * 2, Math.max(1, scale * t));
  ctx.fillStyle = "#4d4d4d";
  ctx.font = `${f.font * scale}px ${FOOT_FAMILY}`;
  ctx.textBaseline = "top";
  lines.forEach((l, i) => ctx.fillText(l, pad, img.height + pad + i * f.line * scale));
  return canvas.convertToBlob({ type: "image/png" });
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Adds footer lines under a rendered SVG by extending its viewport. */
export function withFooterSvg(svg: string, lines: string[], t = 1, measure: Measure = estimateWidth, transparent = false): string {
  if (!lines.length) return svg;
  const m = svg.match(/<svg[^>]*\bwidth="([\d.]+)"[^>]*\bheight="([\d.]+)"/);
  if (!m) return svg;
  const w = Number(m[1]);
  const h = Number(m[2]);
  const f = FOOT(t);
  const nh = h + footerHeight(lines, t);
  const foot = `<g class="truefield-footer"><rect x="${f.pad}" y="${h + f.pad / 2 - 1}" width="${w - f.pad * 2}" height="${t}" fill="#e5e5e5"/>${lines
    .map((l, i) => {
      // A viewer without Geist may set the text wider; pin long lines to their measured width so
      // they can't run past the edge in any renderer.
      const width = Math.min(measure(l, f.font), w - f.pad * 2);
      const pin = width > (w - f.pad * 2) * 0.7 ? ` textLength="${width.toFixed(1)}" lengthAdjust="spacingAndGlyphs"` : "";
      return `<text x="${f.pad}" y="${h + f.pad + i * f.line + f.font}" font-family="'Geist Variable', Geist, system-ui, sans-serif" font-size="${f.font}" fill="#4d4d4d"${pin}>${esc(l)}</text>`;
    })
    .join("")}</g>`;
  return svg
    // Function replacers only: the footer holds user text, and "$&" or "$1" in a string
    // replacement would be read as a pattern and corrupt the SVG.
    .replace(/(<svg[^>]*\bheight=")([\d.]+)(")/, (_s, a: string, _h, c: string) => `${a}${nh}${c}`)
    .replace(/viewBox="([\d.\-]+) ([\d.\-]+) ([\d.]+) ([\d.]+)"/, (_s, a, b, c) => `viewBox="${a} ${b} ${c} ${nh}"`)
    .replace(/<\/svg>\s*$/, () => `${transparent ? "" : `<rect x="0" y="${h}" width="${w}" height="${nh - h}" fill="#ffffff"/>`}${foot}</svg>`);
}

/**
 * Refuses an SVG that isn't one well-formed document, so a broken file is never offered as a
 * successful export. Uses the browser's XML parser when there is one.
 */
export function assertWellFormedSvg(svg: string): string {
  const closes = svg.match(/<\/svg>/g)?.length ?? 0;
  const opens = svg.match(/<svg[\s>]/g)?.length ?? 0;
  if (!opens || opens !== closes || !/<\/svg>\s*$/.test(svg)) throw new Error("Truefield made a malformed SVG, so it wasn't saved. Try PNG, or remove unusual characters from the source note.");
  if (typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error("Truefield made a malformed SVG, so it wasn't saved. Try PNG, or remove unusual characters from the source note.");
  }
  return svg;
}

/** A table chart as SVG (tables are HTML on screen). */
/** A table chart as SVG at exactly width × height (tables are HTML on screen); rows that don't fit are counted. */
export function tableSvg(title: string, cols: { key: string; title: string; numeric: boolean }[], rows: Record<string, unknown>[], width: number, height: number, t = 1, transparent = false): string {
  const pad = 16 * t;
  const rowH = 26 * t;
  const head = 56 * t;
  const moreH = 24 * t;
  const fit = Math.max(0, Math.floor((height - head - rowH - 8 * t) / rowH));
  const shown = rows.length > fit ? rows.slice(0, Math.max(0, Math.floor((height - head - rowH - moreH - 8 * t) / rowH))) : rows;
  const colW = (width - pad * 2) / Math.max(1, cols.length);
  const maxChars = Math.max(4, Math.floor(colW / (7.5 * t)));
  const cell = (v: unknown) => (v == null ? "blank" : typeof v === "number" ? v.toLocaleString(undefined, { maximumFractionDigits: 4 }) : String(v));
  const clip = (s: string) => (s.length > maxChars ? `${s.slice(0, maxChars - 1)}…` : s);
  const text = (x: number, y: number, s: string, o: { anchor?: string; weight?: number; mono?: boolean; color?: string; size?: number } = {}) =>
    `<text x="${x}" y="${y}" text-anchor="${o.anchor ?? "start"}" font-family="${o.mono ? "Geist Mono, monospace" : "Geist, system-ui, sans-serif"}" font-size="${o.size ?? (o.mono ? 12 : 13) * t}" font-weight="${o.weight ?? 400}" fill="${o.color ?? "#171717"}">${esc(s)}</text>`;
  let body = text(pad, 30 * t, title, { weight: 600, size: 16 * t });
  const x = (c: { numeric: boolean }, i: number) => (c.numeric ? pad + (i + 1) * colW - 8 * t : pad + i * colW + 8 * t);
  cols.forEach((c, i) => (body += text(x(c, i), head + 17 * t, clip(c.title), { anchor: c.numeric ? "end" : "start", mono: true, color: "#4d4d4d" })));
  body += `<rect x="${pad}" y="${head + rowH}" width="${width - pad * 2}" height="${t}" fill="#e5e5e5"/>`;
  shown.forEach((r, j) => {
    const y = head + (j + 1) * rowH;
    cols.forEach((c, i) => (body += text(x(c, i), y + 17 * t, clip(cell(r[c.key])), { anchor: c.numeric ? "end" : "start", mono: c.numeric })));
    body += `<rect x="${pad}" y="${y + rowH}" width="${width - pad * 2}" height="${t}" fill="#f0f0f0"/>`;
  });
  if (rows.length > shown.length) body += text(pad, head + (shown.length + 1) * rowH + moreH - 4 * t, `+ ${(rows.length - shown.length).toLocaleString()} more rows not shown. Export the data for the full table.`, { color: "#4d4d4d" });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${transparent ? "" : `<rect width="100%" height="100%" fill="#ffffff"/>`}${body}</svg>`;
}

export async function svgToPng(svg: string, scale: number): Promise<Blob> {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error("Couldn't draw the table"));
      img.src = url;
    });
    const c = new OffscreenCanvas(img.width * scale, img.height * scale);
    const ctx = c.getContext("2d")!;
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0);
    return c.convertToBlob({ type: "image/png" });
  } finally {
    URL.revokeObjectURL(url);
  }
}
