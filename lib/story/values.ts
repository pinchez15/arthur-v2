// Shared readings of a chart's result rows, so the style transform, the check and the renderer agree.
// Pure: no React, DOM, network or clock.

export type Row = Record<string, unknown>;

const ISO_DATE = /^\d{4}-\d{2}(-\d{2})?([T ]\d{2}:\d{2})?/;

export const isDateLike = (v: unknown) => v instanceof Date || (typeof v === "string" && ISO_DATE.test(v));

/** Distinct values of a field in first-seen order. Blanks (null) are kept so every mark maps to a color. */
export function firstSeen(values: Row[], key: string): unknown[] {
  const seen: unknown[] = [];
  const set = new Set<unknown>();
  for (const v of values) {
    if (v.kind !== undefined && v.kind !== "box") continue;
    const x = v[key];
    if (x === undefined || set.has(x)) continue;
    set.add(x);
    seen.push(x);
  }
  return seen;
}

const present = (values: Row[], key: string) => values.filter((v) => v[key] !== null && v[key] !== undefined);

/** Every value is a number: categories with a natural order (grade 1, 2, 3). */
export const allNumbers = (values: Row[], key: string) => present(values, key).length > 0 && present(values, key).every((v) => typeof v[key] === "number" || typeof v[key] === "bigint");
/** Every value is a date or an ISO date string. */
export const allDates = (values: Row[], key: string) => present(values, key).length > 0 && present(values, key).every((v) => isDateLike(v[key]));
/** Unordered categories: text or yes/no, not numbers or dates. */
export const isCategory = (values: Row[], key: string) =>
  present(values, key).length > 0 && present(values, key).every((v) => (typeof v[key] === "string" && !isDateLike(v[key])) || typeof v[key] === "boolean");
/** Values the author can pick as a focus: anything but dates (a single point in time is a filter, not a focus). */
export const focusable = (values: Row[], key: string) => present(values, key).length > 0 && !allDates(values, key);

/** Focus values that are on the chart, compared as text so 3 and "3" match. */
export function liveFocus(focus: readonly unknown[] | undefined, values: unknown[]): Set<string> {
  const on = new Set(values.map((v) => String(v)));
  return new Set((focus ?? []).filter((f) => f !== null && on.has(String(f))).map((f) => String(f)));
}

/** Category labels long or many enough that the renderer angles them (lib/chart/render.ts uses this). */
export function labelsAngled(values: Row[], key = "x"): boolean {
  const labels = new Set(values.map((v) => String(v[key] ?? "")));
  const longest = Math.max(0, ...[...labels].map((l) => l.length));
  // Few short labels fit side by side. Six labels of 13 characters already collide at a normal chart
  // width, so the total length counts too, not just how many there are.
  if (labels.size * longest > 70) return true;
  return !(labels.size <= 6 || (labels.size <= 12 && longest <= 8));
}

/** Adds or removes a focus value (compared as text). Never grows past `max`, so the manifest stays valid. */
export function toggleFocus<T extends string | number | boolean>(focus: readonly (T | null)[] | undefined, v: T, max: number): (T | null)[] {
  const cur = focus ?? [];
  if (cur.some((f) => String(f) === String(v))) return cur.filter((f) => String(f) !== String(v));
  return cur.length >= max ? [...cur] : [...cur, v];
}

/** A number from a row value; DuckDB can hand very large integers back as text. */
export const toNumber = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "bigint" || typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
};
