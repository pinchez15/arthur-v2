// Shape check for user-authored SQL (SQL editor, custom SQL steps). PRD §7.3, D1.
// Runs inside the engine that will execute the query (browser worker or server sandbox).
// The engine lockdown (no external access, locked config) is the second, independent layer.

export const MAX_SQL_LENGTH = 20_000;

export type GuardResult = { ok: true } | { ok: false; reason: string };

/** SQL that asks DuckDB to parse `userSql` without running it. */
export function serializeProbe(userSql: string): string {
  return `SELECT json_serialize_sql(${"'" + userSql.replaceAll("'", "''") + "'"}) AS j`;
}

/** Inspect the parser output from serializeProbe. */
export function checkSerialized(json: string): GuardResult {
  let tree: unknown;
  try {
    tree = JSON.parse(json);
  } catch {
    return { ok: false, reason: "The query could not be parsed." };
  }
  const t = tree as { error?: boolean; error_message?: string; statements?: unknown[] };
  if (t.error) {
    const msg = t.error_message ?? "";
    if (/Only SELECT statements/i.test(msg)) return { ok: false, reason: "Only SELECT queries are allowed here. Truefield never changes your data from the SQL editor." };
    return { ok: false, reason: msg.replace(/^Parser Error: /, "") || "The query could not be parsed." };
  }
  if (!Array.isArray(t.statements) || t.statements.length !== 1) return { ok: false, reason: "Run one query at a time (remove the extra semicolon-separated statements)." };
  const fn = findTableFunction(t.statements[0]);
  if (fn) return { ok: false, reason: `Reading files or system tables with ${fn}() is not allowed. Query your project's tables instead.` };
  return { ok: true };
}

export function precheck(userSql: string): GuardResult {
  const s = userSql.trim();
  if (!s) return { ok: false, reason: "Write a query first." };
  if (s.length > MAX_SQL_LENGTH) return { ok: false, reason: `Queries are limited to ${MAX_SQL_LENGTH.toLocaleString()} characters.` };
  if (s.includes("\u0000")) return { ok: false, reason: "The query contains an invalid character." };
  return { ok: true };
}

function findTableFunction(node: unknown): string | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = findTableFunction(n);
      if (r) return r;
    }
    return null;
  }
  const o = node as Record<string, unknown>;
  if (o.type === "TABLE_FUNCTION") {
    const fn = o.function as { function_name?: string } | undefined;
    return fn?.function_name ?? "a table function";
  }
  for (const v of Object.values(o)) {
    const r = findTableFunction(v);
    if (r) return r;
  }
  return null;
}
