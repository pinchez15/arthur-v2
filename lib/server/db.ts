// Server-only database access. All user requests run as role `arthur_app` (D22) with the user's
// claims set, so Postgres RLS applies to Truefield's own server code, not just to direct clients.
import postgres from "postgres";

type Sql = postgres.Sql;
export type Tx = postgres.TransactionSql;

let pool: Sql | null = null;

export function db(): Sql {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    pool = postgres(url, { max: 10, idle_timeout: 20, prepare: false, onnotice: () => {} });
  }
  return pool;
}

/** Run `fn` as the given user. RLS enforces ownership on every row it touches. */
export async function asUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!/^[A-Za-z0-9_\-|.:]{1,128}$/.test(userId)) throw new Error("Invalid user id");
  return db().begin(async (tx) => {
    await tx`SELECT set_config('request.jwt.claims', ${JSON.stringify({ sub: userId, role: "authenticated" })}, true)`;
    await tx`SET LOCAL ROLE arthur_app`;
    return fn(tx);
  }) as Promise<T>;
}

/** Worker/maintenance access that bypasses RLS. Never call from a request handler with user input as the scope. */
export async function asService<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db().begin(async (tx) => {
    await tx`SET LOCAL ROLE service_role`;
    return fn(tx);
  }) as Promise<T>;
}

export async function closeDb() {
  if (pool) await pool.end();
  pool = null;
}
