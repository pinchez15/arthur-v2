// Plain-language display names for fields in chart titles, axes and tooltips. The data keeps its
// real column names (shelves, SQL, method notes); only what a reader of the chart sees changes.

const UNITS: Record<string, string> = {
  pct: "%", percent: "%", g: "g", kg: "kg", lb: "lb", lbs: "lb", mm: "mm", cm: "cm", m: "m", km: "km", mi: "mi",
  usd: "$", eur: "€", gbp: "£", s: "s", sec: "s", secs: "s", ms: "ms", min: "min", hrs: "hours", hr: "hours", c: "°C", f: "°F",
};

/** "hours_studied" → "hours studied", "body_mass_g" → "body mass (g)", "attendance_pct" → "attendance (%)", "GDP" stays. */
export function displayName(field: string): string {
  if (!/[_\-.]/.test(field) && !/[a-z][A-Z]/.test(field)) return field;
  const words = field
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/[_\-.\s]+/)
    .filter(Boolean);
  const last = words.at(-1)!.toLowerCase();
  const unit = words.length > 1 ? UNITS[last] : undefined;
  const body = (unit ? words.slice(0, -1) : words).map((w) => (/^[A-Z0-9]+$/.test(w) && w.length > 1 ? w : w.toLowerCase())).join(" ");
  return unit ? `${body} (${unit})` : body;
}

const capitalise = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Replaces whole-word field names in a label and capitalises it. */
export function humaniseLabel(text: string, fields: string[]): string {
  const names = fields.filter((f) => displayName(f) !== f).sort((a, b) => b.length - a.length);
  if (!names.length) return capitalise(text);
  const re = new RegExp(`(?<![\\w])(${names.map(escapeRe).join("|")})(?![\\w])`, "g");
  return capitalise(text.replace(re, (m) => displayName(m)));
}
