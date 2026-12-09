// Agent rendering (PRD §7.10): data plus the author's content decisions in, a chart that follows the
// story method out. Every step is the website's own: compileChart, the server engine, buildSpec with
// story style, the export footer and the story check. Nothing here decides the design on its own.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { Resvg } from "@resvg/resvg-js";
import { ChartFormat, FieldRef, ImportOptions, newWorksheet, Worksheet, type Column } from "@/lib/model/schema";
import { readerSql } from "@/lib/engine/ingest";
import { compileChart, MAX_MARKS, methodLine } from "@/lib/query/chart";
import { rowsToObjects } from "@/lib/engine/result";
import { buildSpec, exportChart } from "@/lib/chart/render";
import { estimateWidth, footerHeight, SIZES, tableSvg, textScale, withFooterSvg, wrapFooter } from "@/lib/chart/export";
import { checkChart, ENGINE_VERSION, type CheckResult } from "@/lib/story";
import { runEngineJob } from "@/lib/server/engine";
import type { BrandKit } from "./brand";

/** Most rows an agent can send in one call; larger data belongs in a server project (PRD §7.10). */
export const MAX_ROWS = 5000;
/** Most characters of CSV in one call (about 2 MB). */
export const MAX_CSV = 2_000_000;
/** Values an agent's CSV most often uses for "no value". */
const NULL_MARKERS = ["NA", "N/A", "NaN", "null", "NULL", "None"];
export const AGENT_CHARTS = ["bar", "stacked_bar", "line", "area", "scatter", "histogram", "boxplot", "heatmap", "table"] as const;

const Cell = z.union([z.string().max(2000), z.number(), z.boolean(), z.null()]);
const Field = z.object({
  field: z.string().min(1).max(200).describe("A column name, exactly as it appears in the data."),
  agg: FieldRef.shape.agg.optional().describe("How to summarise a measure: sum, avg, median, min, max, count, count_distinct, or none."),
  timeUnit: FieldRef.shape.timeUnit.optional().describe("For dates: year, quarter, month, week, day, and so on."),
});

export const RenderInput = z
  .object({
    csv: z.string().max(MAX_CSV).optional().describe("The data as CSV text with a header row. Send this or rows, not both."),
    rows: z.array(z.record(z.string().max(200), Cell)).max(MAX_ROWS).optional().describe("The data as an array of objects, one per row. Send this or csv."),
    chart: z.enum(AGENT_CHARTS).describe("bar for comparing categories; line for change over time; stacked_bar or area for parts of a total; scatter for two measures; histogram or boxplot for a distribution; heatmap for two categories; table when exact values matter."),
    x: Field.optional().describe("Horizontal axis: usually the category or the date."),
    y: Field.optional().describe("Vertical axis: usually the measure, with agg."),
    color: Field.optional().describe("Optional split into series. Use sparingly: story style grays every series except the focus."),
    columns: z.array(Field).max(20).optional().describe("For chart=table: the columns to show, in order."),
    headline: z.string().max(200).optional().describe("The takeaway in one sentence, written from the author's main point, e.g. 'Gentoo penguins are the heaviest by a wide margin'. Never just the field names."),
    subtitle: z.string().max(200).optional(),
    focus: z.array(z.union([z.string().max(200), z.number(), z.boolean()])).max(20).optional().describe("The category or series values that carry the point. They get the accent color; everything else goes gray."),
    sort: ChartFormat.shape.sort.optional().describe("none lets story style sort bars by value; asc/desc by value; x_asc/x_desc by category."),
    numberFormat: ChartFormat.shape.numberFormat.optional(),
    source: z.string().max(240).optional().describe("Where the data comes from, printed under the chart."),
    size: z.enum(["slide", "doc", "square", "narrow"]).optional().describe("slide is 1600 × 900, the default."),
    storyStyle: z.boolean().optional().describe("Leave on. Turning it off brings back gridlines, legends and default colors."),
  })
  .refine((v) => !!v.csv !== !!v.rows, { message: "Send the data as csv or as rows, not both and not neither." });
export type RenderInput = z.infer<typeof RenderInput>;

export interface Rendered {
  title: string;
  svg: string;
  png: Buffer;
  width: number;
  height: number;
  check: CheckResult;
  /** Plain-language notes the chart carries: aggregation, sampling, blanks left out. */
  notes: string[];
  rowCount: number;
  engineVersion: string;
}

export class RenderError extends Error {}

const FONTS = ["geist-sans/Geist-Regular.ttf", "geist-sans/Geist-Medium.ttf", "geist-sans/Geist-SemiBold.ttf", "geist-mono/GeistMono-Regular.ttf", "geist-mono/GeistMono-Medium.ttf"];
const fontFiles = () => FONTS.map((f) => path.join(/*turbopackIgnore: true*/ process.cwd(), "node_modules/geist/dist/fonts", f));

/** PNG of an SVG with the app's own fonts (Geist, Geist Mono), at `zoom` times its size. */
export function rasterize(svg: string, zoom: number): Buffer {
  return new Resvg(svg, { font: { fontFiles: fontFiles(), loadSystemFonts: false, defaultFontFamily: "Geist" }, fitTo: { mode: "zoom", value: zoom }, background: "#ffffff" }).render().asPng();
}

/** A fresh, locked-down engine run over just this request's data file (D31). */
async function query(file: string, read: string, workDir: string, sql: string) {
  const r = await runEngineJob({ mode: "query", workDir, inputs: [file], prelude: [`CREATE VIEW data AS SELECT * FROM ${read}`], sql, untrusted: false, limits: { maxRows: MAX_MARKS + 1, deadlineMs: 20_000, memoryMb: 512 } });
  if (!r.ok) throw new RenderError(r.kind === "error" || r.kind === "refused" ? `The data couldn't be read: ${r.reason}` : r.reason);
  return r;
}

export async function renderForAgent(input: RenderInput, brand?: BrandKit | null): Promise<Rendered> {
  const work = mkdtempSync(path.join(os.tmpdir(), "truefield-agent-"));
  try {
    const file = path.join(work, input.csv ? "data.csv" : "data.json");
    writeFileSync(file, input.csv ?? JSON.stringify(input.rows));
    // The website's own reader. An agent has no import preview to pick missing-value markers in, so the
    // common ones count as blanks.
    const read = readerSql(file, ImportOptions.parse({ format: input.csv ? "csv" : "json", nullValues: input.csv ? NULL_MARKERS : [] }));

    const described = await query(file, read, work, "SELECT * FROM data LIMIT 0");
    const columns: Column[] = described.columns;
    const names = new Set(columns.map((c) => c.name));
    for (const f of [input.x, input.y, input.color, ...(input.columns ?? [])]) {
      if (f && !names.has(f.field)) throw new RenderError(`There is no column named "${f.field}". The columns are: ${[...names].join(", ")}.`);
    }

    const now = Date.now();
    const ref = (f?: z.infer<typeof Field>) => (f ? FieldRef.parse(f) : undefined);
    const w = Worksheet.parse(
      newWorksheet({
        id: "agent",
        datasetId: "agent",
        name: input.headline ?? "Chart",
        now,
        chart: input.chart,
        x: ref(input.x),
        y: ref(input.y),
        color: ref(input.color),
        detail: (input.columns ?? []).map((c) => FieldRef.parse(c)),
        format: ChartFormat.parse({
          title: input.headline?.trim() || undefined,
          subtitle: input.subtitle?.trim() || undefined,
          focus: input.focus,
          sort: input.sort ?? "none",
          numberFormat: input.numberFormat ?? "auto",
          story: input.storyStyle ?? true,
          color: brand?.accent,
        }),
      }),
    );

    let q;
    try {
      q = compileChart({ worksheet: w, datasetSql: "SELECT * FROM data", columns, calcFields: [] });
    } catch (e) {
      throw new RenderError(e instanceof Error ? e.message : String(e));
    }
    const result = await query(file, read, work, q.sql);
    const values = rowsToObjects(result).slice(0, MAX_MARKS);
    if (!values.length) throw new RenderError("The chart has no rows to draw. Check the column names and that the measure has numbers.");

    const { width, height } = SIZES[input.size ?? "slide"];
    const t = textScale(width);
    const footer = wrapFooter([...(input.source?.trim() ? [`Source: ${input.source.trim()}`] : []), ...(brand?.footer ? [brand.footer] : [])], { width, height, t, measure: estimateWidth });
    const chartH = height - footerHeight(footer, t);
    const method = methodLine(q.labels, values);
    const subtitle = [w.format.subtitle, method].filter(Boolean) as string[];

    let svg: string;
    if (w.chart === "table") {
      svg = tableSvg(q.labels.title, q.spec.columns as never, values, width, chartH, t);
    } else {
      const built = await buildSpec(q, w, values, { width, height: chartH, forExport: true, textScale: t });
      built.spec.title = { text: q.labels.title, subtitle };
      // A margin like a slide's: the export spec is set flush for the website's framed preview.
      built.spec.padding = { top: 20 * t, right: 20 * t, bottom: 8 * t, left: 16 * t };
      svg = await (await exportChart(built, "svg")).text();
    }
    svg = withFooterSvg(svg, footer, t, estimateWidth);

    const png = rasterize(svg, 1);

    const check = checkChart({ worksheet: w, values, defaultTitle: w.format.title ? undefined : q.labels.title, axisTitles: [q.labels.xTitle, q.labels.yTitle, q.labels.colorTitle] });
    return { title: q.labels.title, svg, png, width, height, check, notes: [method, ...q.labels.notes].filter(Boolean) as string[], rowCount: values.length, engineVersion: ENGINE_VERSION };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
