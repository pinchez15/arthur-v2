// Truefield's Vega-Lite theme. Categorical palette: the dataviz reference instance (validated:
// adjacent CVD ΔE ≥ 11.8, normal-vision ≥ 20.5 on #fff). Four slots are below 3:1 against white,
// so relief is required: every chart has a table view and optional direct labels (decision D12).
import { CHART, COLOR } from "@/lib/design/tokens";

export const CATEGORICAL: readonly string[] = CHART.categorical;
export const SEQUENTIAL: readonly string[] = CHART.sequential;
export const DIVERGING: readonly string[] = CHART.diverging;

const INK = COLOR.ink;
const BODY = COLOR.body;
const GRID = COLOR.hairline;
const AXIS = CHART.axis;
export const FONT = "Geist Variable, Geist, Inter, system-ui, sans-serif";
const MONO = "Geist Mono Variable, Geist Mono, ui-monospace, monospace";

export function vegaConfig(opts: { palette?: "categorical" | "sequential" | "diverging"; forExport?: boolean; textScale?: number; transparent?: boolean } = {}) {
  const size = opts.textScale ?? (opts.forExport ? 1.15 : 1);
  return {
    background: opts.transparent ? "transparent" : COLOR.canvas,
    font: FONT,
    padding: { top: 8, right: 12, bottom: 8, left: 8 },
    view: { stroke: null },
    title: { color: INK, fontSize: 16 * size, fontWeight: 600, anchor: "start", offset: 12, subtitleColor: BODY, subtitleFontSize: 12 * size },
    axis: {
      labelColor: BODY,
      labelFont: MONO,
      labelFontSize: 11 * size,
      titleColor: BODY,
      titleFont: FONT,
      titleFontSize: 12 * size,
      titleFontWeight: 500,
      titlePadding: 10,
      gridColor: GRID,
      gridWidth: 1,
      domainColor: AXIS,
      tickColor: AXIS,
      tickSize: 4,
      labelPadding: 4,
      labelLimit: 180 * size, // scales with the text so export labels aren't cut shorter than on screen
    },
    axisBand: { grid: false, domain: true, ticks: false },
    axisX: { grid: false },
    legend: { labelColor: BODY, labelFontSize: 12 * size, titleColor: BODY, titleFontSize: 12 * size, titleFontWeight: 500, symbolType: "circle", symbolSize: 80, orient: "top", direction: "horizontal", offset: 8 },
    range: {
      category: CATEGORICAL,
      ordinal: SEQUENTIAL.slice(2),
      ramp: opts.palette === "diverging" ? DIVERGING : SEQUENTIAL,
      heatmap: opts.palette === "diverging" ? DIVERGING : SEQUENTIAL,
      diverging: DIVERGING,
    },
    bar: { fill: CATEGORICAL[0], cornerRadiusEnd: 4, continuousBandSize: 12 },
    rect: { fill: CATEGORICAL[0] },
    line: { stroke: CATEGORICAL[0], strokeWidth: 2, strokeCap: "round", strokeJoin: "round" },
    area: { fill: CATEGORICAL[0], opacity: 0.85, line: { strokeWidth: 2 } },
    point: { fill: CATEGORICAL[0], filled: true, size: 64, opacity: 0.8, stroke: COLOR.canvas, strokeWidth: 1 },
    circle: { size: 64 },
    text: { color: INK, font: MONO, fontSize: 11 * size },
    scale: { bandPaddingInner: 0.35, bandPaddingOuter: 0.2 },
    geoshape: { stroke: COLOR.canvas, strokeWidth: 0.5 },
  };
}
