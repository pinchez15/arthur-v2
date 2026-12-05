// Arthur's Vega-Lite theme. Categorical palette: the dataviz reference instance (validated:
// adjacent CVD ΔE ≥ 11.8, normal-vision ≥ 20.5 on #fff). Four slots are below 3:1 against white,
// so relief is required: every chart has a table view and optional direct labels (decision D12).
export const CATEGORICAL = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
export const SEQUENTIAL = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];
export const DIVERGING = ["#1757ac", "#338ced", "#9dc8f7", "#efefef", "#f4a3a3", "#ec4647", "#b52a2b"];

const INK = "#171717";
const BODY = "#4d4d4d";
const GRID = "#ebebeb";
const AXIS = "#c2c2c2";
const FONT = "Geist Variable, Geist, Inter, system-ui, sans-serif";
const MONO = "Geist Mono Variable, Geist Mono, ui-monospace, monospace";

export function vegaConfig(opts: { palette?: "categorical" | "sequential" | "diverging"; forExport?: boolean } = {}) {
  const size = opts.forExport ? 1.15 : 1;
  return {
    background: "#ffffff",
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
      labelLimit: 160,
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
    point: { fill: CATEGORICAL[0], filled: true, size: 64, opacity: 0.8, stroke: "#ffffff", strokeWidth: 1 },
    circle: { size: 64 },
    text: { color: INK, font: MONO, fontSize: 11 * size },
    scale: { bandPaddingInner: 0.35, bandPaddingOuter: 0.2 },
    geoshape: { stroke: "#ffffff", strokeWidth: 0.5 },
  };
}
