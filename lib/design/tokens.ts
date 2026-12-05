// The design tokens charts need, in TypeScript. Vega can't read CSS variables, so these mirror
// app/globals.css exactly; lib/design/tokens.test.ts fails if the two drift apart.
export const COLOR = {
  ink: "#171717",
  body: "#4d4d4d",
  mute: "#888888",
  hairline: "#ebebeb",
  hairlineStrong: "#a1a1a1",
  canvas: "#ffffff",
  canvasSoft: "#fafafa",
} as const;

/** Chart palettes (dataviz reference instance; validated, see decision D12). Also exposed as --color-chart-* in CSS. */
export const CHART = {
  categorical: ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"],
  sequential: ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"],
  diverging: ["#1757ac", "#338ced", "#9dc8f7", "#efefef", "#f4a3a3", "#ec4647", "#b52a2b"],
  /** Axis domain and tick lines: between hairline and hairline-strong so axes recede but stay visible. */
  axis: "#c2c2c2",
} as const;
