// Runs ONE untrusted query and exits. Spawned by sandbox.ts with an empty environment,
// cwd = the job directory, and (on Linux) inside gVisor + cgroups. Reads a JSON job from stdin,
// writes a JSON result to stdout. Never has storage or database credentials.
import { DuckDBInstance, DuckDBTimestampTZValue } from "@duckdb/node-api";

// The only variables the launcher passes are limits for the OS wrapper; the child keeps none.
for (const k of Object.keys(process.env)) if (k.startsWith("ARTHUR_SB_")) delete process.env[k];

// Print TIMESTAMPTZ in UTC, as the browser does, whatever the host zone (stack-v2 parity).
DuckDBTimestampTZValue.timezoneOffsetInMinutes = 0;
import { checkSerialized, precheck, serializeProbe } from "../../lib/query/guard.ts";
import { nativeCell } from "../../lib/engine/result.ts";
import { toColumnType } from "../../lib/query/types.ts";

interface Job {
  /** export: run the (guard-checked) query and write its full result to export.csv/.parquet in the job dir. */
  mode: "query" | "ingest" | "export";
  exportFormat?: "csv" | "parquet";
  database?: string;
  load: string[];
  extensionDir?: string;
  /** Read-only DuckDB files to attach, as alias -> absolute path inside the job dir. */
  attach: Record<string, string>;
  /** Trusted SQL compiled by Arthur (views over attached tables). Runs before lockdown. */
  prelude: string[];
  /** Trusted compiled SQL (worksheets, profiles) or untrusted user SQL. */
  sql: string;
  untrusted: boolean;
  limits: { memoryMb: number; threads: number; maxRows: number; tempMb: number };
}

async function main() {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  const job = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Job;
  const out = (o: unknown) => process.stdout.write(JSON.stringify(o));

  const ingest = job.mode === "ingest";
  // The database always lives directly in the job directory, whatever path the caller spelled.
  const dbFile = ingest ? `${process.cwd()}/${(job.database ?? "").split("/").pop()}` : ":memory:";
  if (ingest && !/^[\w.-]+\.duckdb$/.test(dbFile.split("/").pop()!)) return out({ ok: false, kind: "error", reason: "bad database name" });
  const db = await DuckDBInstance.create(dbFile, {
    memory_limit: `${job.limits.memoryMb}MB`,
    threads: String(job.limits.threads),
    max_temp_directory_size: `${job.limits.tempMb}MB`,
    temp_directory: process.cwd() + "/tmp",
    autoinstall_known_extensions: "false",
    autoload_known_extensions: "false",
    allow_community_extensions: "false",
    ...(job.extensionDir ? { extension_directory: job.extensionDir } : {}),
  });
  const conn = await db.connect();
  await conn.run("SET TimeZone = 'UTC'"); // TIMESTAMPTZ prints as in the browser, whatever the host zone
  for (const e of job.load) {
    if (!/^[a-z_]{1,20}$/.test(e)) throw new Error("bad extension");
    await conn.run(`LOAD ${e}`);
  }
  for (const [alias, file] of Object.entries(job.attach)) {
    if (!/^[a-z][a-z0-9_]{0,40}$/.test(alias)) throw new Error("bad alias");
    await conn.run(`ATTACH '${file.replaceAll("'", "''")}' AS ${alias} (READ_ONLY)`);
  }
  for (const s of job.prelude) await conn.run(s);
  // Ingest may read, and export may write, files in the job directory only; queries touch no files.
  if (ingest || job.mode === "export") await conn.run(`SET allowed_directories = ['${process.cwd().replaceAll("'", "''")}/']`);
  await conn.run("SET enable_external_access = false");
  await conn.run("SET lock_configuration = true");

  if (ingest) {
    // Trusted import SQL compiled by Arthur; the file it parses is the untrusted part.
    await conn.run(job.sql);
    const table = /TABLE "((?:[^"]|"")+)"/.exec(job.sql)?.[1]?.replaceAll('""', '"');
    if (!table) return out({ ok: false, kind: "error", reason: "no table in import" });
    const q = `"${table.replaceAll('"', '""')}"`;
    const cols = await conn.runAndReadAll(`SELECT * EXCLUDE (__rid) FROM ${q} LIMIT 0`);
    const n = await conn.runAndReadAll(`SELECT count(*) FROM ${q}`);
    await conn.run("CHECKPOINT");
    const types = cols.columnTypes().map((t) => t.toString());
    return out({
      ok: true,
      columns: cols.columnNames().map((name, i) => ({ name, type: toColumnType(types[i]!), rawType: types[i] })),
      rows: [],
      rowCount: Number(n.getRows()[0]![0]),
      truncated: false,
      diagnostics: { envKeys: Object.keys(process.env).filter((k) => !k.startsWith("__")).length },
    });
  }

  if (job.untrusted) {
    const pre = precheck(job.sql);
    if (!pre.ok) return out({ ok: false, kind: "refused", reason: pre.reason });
    const probe = await conn.runAndReadAll(serializeProbe(job.sql));
    const g = checkSerialized(String(probe.getRows()[0]![0]));
    if (!g.ok) return out({ ok: false, kind: "refused", reason: g.reason });
  }

  if (job.mode === "export") {
    const fmt = job.exportFormat === "parquet" ? "parquet" : "csv";
    const file = `${process.cwd()}/export.${fmt}`.replaceAll("'", "''");
    await conn.run(`COPY (SELECT * FROM (${job.sql.trim().replace(/;+\s*$/, "")})) TO '${file}' (FORMAT ${fmt}${fmt === "csv" ? ", HEADER" : ""})`);
    const n = await conn.runAndReadAll(`SELECT count(*) FROM (${job.sql.trim().replace(/;+\s*$/, "")})`);
    return out({ ok: true, columns: [], rows: [], rowCount: Number(n.getRows()[0]![0]), truncated: false, diagnostics: { envKeys: Object.keys(process.env).filter((k) => !k.startsWith("__")).length } });
  }

  const reader = await conn.runAndReadAll(`SELECT * FROM (${job.sql.trim().replace(/;+\s*$/, "")}) LIMIT ${job.limits.maxRows + 1}`);
  const names = reader.columnNames();
  const types = reader.columnTypes().map((t) => t.toString());
  const raw = reader.getRows();
  const truncated = raw.length > job.limits.maxRows;
  const rows = raw.slice(0, job.limits.maxRows).map((r) =>
    r.map(nativeCell),
  );
  out({
    ok: true,
    columns: names.map((n, i) => ({ name: n, type: toColumnType(types[i]!), rawType: types[i] })),
    rows,
    truncated,
    diagnostics: { envKeys: Object.keys(process.env).filter((k) => !k.startsWith("__")).length },
  });
}

main().catch((e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e);
  process.stdout.write(JSON.stringify({ ok: false, kind: "error", reason: msg.split("\n")[0]!.slice(0, 500) }));
});
