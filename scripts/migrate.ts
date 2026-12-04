// Applies db/migrations in order. With --dev-shim (local Postgres only) applies the Supabase stand-ins first.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";

const url = process.env.DATABASE_URL ?? "postgres://postgres@localhost:54329/arthur";
const sql = postgres(url, { onnotice: () => {} });
const dir = path.resolve(import.meta.dirname, "../db/migrations");
try {
  if (process.argv.includes("--dev-shim") || /localhost|127\.0\.0\.1/.test(url)) await sql.unsafe(readFileSync(path.resolve(dir, "../dev-shim.sql"), "utf8"));
  const exists = await sql`SELECT to_regclass('public._migrations') AS t`;
  const done = new Set<string>(exists[0]?.t ? (await sql`SELECT name FROM public._migrations`).map((r) => r.name as string) : []);
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    if (done.has(f)) continue;
    await sql.begin(async (tx) => {
      await tx.unsafe(readFileSync(path.join(dir, f), "utf8"));
      await tx`INSERT INTO public._migrations (name) VALUES (${f})`;
    });
    console.log(`applied ${f}`);
  }
} finally {
  await sql.end();
}
