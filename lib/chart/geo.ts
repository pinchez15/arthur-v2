// Bundled geographies for choropleths (no tile server, works offline). Names are matched case-insensitively;
// US states also match two-letter codes.
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";

const US_CODES: Record<string, string> = { AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", PR: "Puerto Rico" };
const WORLD_ALIASES: Record<string, string> = { usa: "united states of america", "united states": "united states of america", us: "united states of america", uk: "united kingdom", "great britain": "united kingdom", russia: "russia", "south korea": "south korea", "czech republic": "czechia" };

export interface GeoFeature {
  type: "Feature";
  id?: string | number;
  properties: { name: string; c?: number | null; matched?: boolean };
  geometry: unknown;
}

export async function loadGeo(kind: "us_states" | "world_countries"): Promise<GeoFeature[]> {
  const topo = (kind === "us_states" ? (await import("us-atlas/states-10m.json")).default : (await import("world-atlas/countries-110m.json")).default) as unknown as Topology;
  const obj = topo.objects[kind === "us_states" ? "states" : "countries"] as GeometryCollection;
  return (feature(topo, obj) as unknown as { features: GeoFeature[] }).features;
}

export function normalizeGeoKey(kind: "us_states" | "world_countries", raw: string): string {
  const k = raw.trim();
  if (kind === "us_states" && k.length === 2 && US_CODES[k.toUpperCase()]) return US_CODES[k.toUpperCase()]!.toLowerCase();
  const l = k.toLowerCase();
  return kind === "world_countries" ? (WORLD_ALIASES[l] ?? l) : l;
}

/** Joins query rows {x, c} onto features; returns features plus names that matched nothing. */
export function joinGeo(kind: "us_states" | "world_countries", features: GeoFeature[], rows: { x: unknown; c: unknown }[]) {
  const byName = new Map<string, number | null>();
  for (const r of rows) if (r.x != null) byName.set(normalizeGeoKey(kind, String(r.x)), r.c == null ? null : Number(r.c));
  const used = new Set<string>();
  const out = features.map((f) => {
    const key = f.properties.name.toLowerCase();
    const has = byName.has(key);
    if (has) used.add(key);
    return { ...f, properties: { ...f.properties, c: has ? byName.get(key)! : null, matched: has } };
  });
  const unmatched = rows.map((r) => String(r.x)).filter((x) => !used.has(normalizeGeoKey(kind, x)));
  return { features: out, unmatched };
}
