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
  const base = (w.format.title || w.name).replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").toLowerCase().slice(0, 80) || "chart";
  return `${base}.${ext}`;
}

const FOOT_FONT = "13px 'Geist Variable', Geist, system-ui, sans-serif";
const FOOT_LINE = 20;

/** Adds footer lines under a rendered PNG. */
export async function withFooterPng(png: Blob, lines: string[], scale: number): Promise<Blob> {
  if (!lines.length) return png;
  const img = await createImageBitmap(png);
  const pad = 16 * scale;
  const h = img.height + pad + lines.length * FOOT_LINE * scale;
  const canvas = new OffscreenCanvas(img.width, h);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, img.width, h);
  ctx.drawImage(img, 0, 0);
  ctx.fillStyle = "#e5e5e5";
  ctx.fillRect(pad, img.height + pad / 2, img.width - pad * 2, scale);
  ctx.fillStyle = "#4d4d4d";
  ctx.font = FOOT_FONT.replace("13px", `${13 * scale}px`);
  ctx.textBaseline = "top";
  lines.forEach((l, i) => ctx.fillText(l, pad, img.height + pad + i * FOOT_LINE * scale, img.width - pad * 2));
  return canvas.convertToBlob({ type: "image/png" });
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Adds footer lines under a rendered SVG by extending its viewport. */
export function withFooterSvg(svg: string, lines: string[]): string {
  if (!lines.length) return svg;
  const m = svg.match(/<svg[^>]*\bwidth="([\d.]+)"[^>]*\bheight="([\d.]+)"/);
  if (!m) return svg;
  const w = Number(m[1]);
  const h = Number(m[2]);
  const nh = h + 16 + lines.length * FOOT_LINE;
  const foot = `<g class="arthur-footer"><rect x="16" y="${h + 7}" width="${w - 32}" height="1" fill="#e5e5e5"/>${lines
    .map((l, i) => `<text x="16" y="${h + 16 + i * FOOT_LINE + 13}" font-family="Geist, system-ui, sans-serif" font-size="13" fill="#4d4d4d">${esc(l)}</text>`)
    .join("")}</g>`;
  return svg
    .replace(/(<svg[^>]*\bheight=")([\d.]+)(")/, `$1${nh}$3`)
    .replace(/viewBox="([\d.\-]+) ([\d.\-]+) ([\d.]+) ([\d.]+)"/, (_s, a, b, c) => `viewBox="${a} ${b} ${c} ${nh}"`)
    .replace(/<\/svg>\s*$/, `<rect x="0" y="${h}" width="${w}" height="${nh - h}" fill="#ffffff"/>${foot}</svg>`);
}

/** A table chart as SVG (tables are HTML on screen). */
export function tableSvg(title: string, cols: { key: string; title: string; numeric: boolean }[], rows: Record<string, unknown>[], width: number): string {
  const shown = rows.slice(0, 40);
  const rowH = 26;
  const colW = (width - 32) / Math.max(1, cols.length);
  const height = 56 + (shown.length + 1) * rowH + (rows.length > shown.length ? 24 : 0) + 8;
  const cell = (v: unknown) => (v == null ? "blank" : typeof v === "number" ? v.toLocaleString(undefined, { maximumFractionDigits: 4 }) : String(v));
  const text = (x: number, y: number, s: string, o: { anchor?: string; weight?: number; mono?: boolean; color?: string } = {}) =>
    `<text x="${x}" y="${y}" text-anchor="${o.anchor ?? "start"}" font-family="${o.mono ? "Geist Mono, monospace" : "Geist, system-ui, sans-serif"}" font-size="${o.mono ? 12 : 13}" font-weight="${o.weight ?? 400}" fill="${o.color ?? "#171717"}">${esc(s.slice(0, 48))}</text>`;
  let body = text(16, 30, title, { weight: 600 }).replace('font-size="13"', 'font-size="16"');
  cols.forEach((c, i) => (body += text(c.numeric ? 16 + (i + 1) * colW - 8 : 16 + i * colW + 8, 56 + 17, c.title, { anchor: c.numeric ? "end" : "start", mono: true, color: "#4d4d4d" })));
  body += `<rect x="16" y="${56 + rowH}" width="${width - 32}" height="1" fill="#e5e5e5"/>`;
  shown.forEach((r, j) => {
    const y = 56 + (j + 1) * rowH;
    cols.forEach((c, i) => (body += text(c.numeric ? 16 + (i + 1) * colW - 8 : 16 + i * colW + 8, y + 17, cell(r[c.key]), { anchor: c.numeric ? "end" : "start", mono: c.numeric })));
    body += `<rect x="16" y="${y + rowH}" width="${width - 32}" height="1" fill="#f0f0f0"/>`;
  });
  if (rows.length > shown.length) body += text(16, height - 14, `+ ${rows.length - shown.length} more rows not shown`, { color: "#4d4d4d" });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#ffffff"/>${body}</svg>`;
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
