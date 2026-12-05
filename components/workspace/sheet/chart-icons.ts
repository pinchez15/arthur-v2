import { AreaChart, BarChart3, BarChartHorizontal, ChartCandlestick, ChartScatter, Grid3x3, LineChart, Map, TableProperties, ChartColumnStacked } from "lucide-react";
import type { ChartType } from "@/lib/model/schema";

export const CHART_ICON: Record<ChartType, React.ComponentType<{ className?: string }>> = {
  bar: BarChart3,
  stacked_bar: ChartColumnStacked,
  line: LineChart,
  area: AreaChart,
  scatter: ChartScatter,
  histogram: BarChartHorizontal,
  boxplot: ChartCandlestick,
  heatmap: Grid3x3,
  map: Map,
  table: TableProperties,
};

export const CHART_LABEL: Record<ChartType, string> = {
  bar: "Bar",
  stacked_bar: "Stacked bar",
  line: "Line",
  area: "Area",
  scatter: "Scatter",
  histogram: "Histogram",
  boxplot: "Box plot",
  heatmap: "Heatmap",
  map: "Map",
  table: "Table",
};
