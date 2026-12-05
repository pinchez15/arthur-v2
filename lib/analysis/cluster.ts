// Similar-value clustering for cleanup (PRD §7.3, "fuzzy dedupe review"). Suggestions only: the
// user approves each cluster before a cluster_merge step is created. Returns plain rows (no JSON or
// list types) so it runs identically on DuckDB-Wasm without extensions and on native DuckDB.
import { ident } from "@/lib/query/sql";

export type ClusterMethod = "fingerprint" | "typo";

/** Normalized key: lowercase, trimmed, punctuation and repeated spaces removed. */
const FP = (q: string) => `regexp_replace(regexp_replace(lower(trim(${q})), '[^a-z0-9 ]', '', 'g'), ' +', ' ', 'g')`;

/** Rows: (cluster key, raw value, rows with that value, cluster total). Clusters with ≥ 2 raw values only. */
export function clusterSql(datasetSql: string, column: string, method: ClusterMethod): string {
  const q = ident(column);
  const values = `SELECT ${q}::VARCHAR AS v, count(*) AS n FROM (${datasetSql}) __c WHERE ${q} IS NOT NULL GROUP BY 1`;
  const keyed =
    method === "fingerprint"
      ? `SELECT ${FP("v")} AS key, v, n FROM vals`
      : // Typos: link distinct fingerprints within edit distance 2 (and ≥ 0.85 similarity) to the smallest key in reach. Bounded to 2,000 keys.
        `SELECT coalesce((SELECT min(p.a) FROM pairs p WHERE p.b = f.fp), f.fp) AS key, f.v, f.n FROM fp f`;
  const typoCtes =
    method === "typo"
      ? `, fp AS (SELECT ${FP("v")} AS fp, v, n FROM vals),
lim AS (SELECT fp, sum(n) AS n FROM fp GROUP BY 1 ORDER BY 2 DESC LIMIT 2000),
pairs AS (SELECT a.fp AS a, b.fp AS b FROM lim a JOIN lim b ON a.fp < b.fp
  WHERE length(a.fp) >= 4 AND abs(length(a.fp) - length(b.fp)) <= 2 AND levenshtein(a.fp, b.fp) <= 2 AND jaro_winkler_similarity(a.fp, b.fp) >= 0.85)`
      : "";
  return `WITH vals AS (${values})${typoCtes}, k AS (${keyed}),
c AS (SELECT key, count(*) AS variants, sum(n) AS total FROM k GROUP BY 1 HAVING count(*) > 1 ORDER BY total DESC, key LIMIT 100)
SELECT k.key, k.v, k.n, c.total FROM k JOIN c USING (key) ORDER BY c.total DESC, k.key, k.n DESC, k.v`;
}

export interface Cluster {
  key: string;
  values: string[];
  total: number;
  /** Suggested canonical value: the most frequent spelling. */
  to: string;
}

export function parseClusters(rows: (string | number | boolean | null)[][]): Cluster[] {
  const out = new Map<string, Cluster>();
  for (const [key, v, , total] of rows) {
    const k = String(key);
    const c = out.get(k) ?? { key: k, values: [], total: Number(total), to: String(v) };
    c.values.push(String(v));
    out.set(k, c);
  }
  return [...out.values()];
}
