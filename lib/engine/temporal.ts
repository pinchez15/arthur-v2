// Exact DATE/TIMESTAMP text, formatted the way native DuckDB prints it, from the raw integers
// Arrow carries. Arrow JS rounds timestamps to milliseconds when it hands out values, which made
// the browser and the server disagree past the third decimal (stack-v2 parity).

const pad = (n: number | bigint, w = 2) => String(n).padStart(w, "0");

/** Proleptic Gregorian date for a count of days since 1970-01-01 (H. Hinnant's civil_from_days). */
export function civilFromDays(days: number): string {
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return y > 0 ? `${pad(y, 4)}-${pad(m)}-${pad(d)}` : `${pad(1 - y, 4)}-${pad(m)}-${pad(d)} (BC)`;
}

const PER_SECOND = [1n, 1_000n, 1_000_000n, 1_000_000_000n] as const;

/**
 * A timestamp of `value` units since the epoch (Arrow TimeUnit: 0 s, 1 ms, 2 µs, 3 ns) as DuckDB
 * prints it: "YYYY-MM-DD HH:MM:SS[.fraction without trailing zeros]", plus "+00" for TIMESTAMPTZ
 * (both engines run in UTC).
 */
export function formatTimestamp(value: bigint, unit: 0 | 1 | 2 | 3, withZone = false): string {
  const per = PER_SECOND[unit];
  const perDay = 86_400n * per;
  let days = value / perDay;
  let rest = value % perDay;
  if (rest < 0n) {
    rest += perDay;
    days -= 1n;
  }
  const secs = Number(rest / per);
  const frac = rest % per;
  const date = civilFromDays(Number(days));
  const bc = date.endsWith(" (BC)");
  let out = `${bc ? date.slice(0, -5) : date} ${pad(Math.floor(secs / 3600))}:${pad(Math.floor(secs / 60) % 60)}:${pad(secs % 60)}`;
  if (frac) out += `.${pad(frac, unit * 3).replace(/0+$/, "")}`;
  if (withZone) out += "+00";
  return bc ? `${out} (BC)` : out;
}
