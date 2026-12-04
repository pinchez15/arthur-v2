import { DuckDBInstance } from "@duckdb/node-api";
const dir = process.argv[2];
// trusted ingest
{ const i = await DuckDBInstance.create(`${dir}/src.duckdb`); const c = await i.connect();
  await c.run("create or replace table src as select range id, range % 10 cat from range(1000)"); c.closeSync(); }
const i = await DuckDBInstance.create(":memory:"); const c = await i.connect();
await c.run(`attach '${dir}/src.duckdb' as s (read_only)`);
await c.run("create view v as select * from s.src where cat < 5");
for (const q of ["set enable_external_access=false","set autoload_known_extensions=false","set autoinstall_known_extensions=false","set allow_community_extensions=false","set memory_limit='256MB'","set threads=2","set lock_configuration=true"]) await c.run(q);
const tryq = async (label, q) => { try { const r = await c.runAndReadAll(q); console.log("ALLOWED ", label, JSON.stringify(r.getRowObjectsJson()).slice(0,80)); } catch (e) { console.log("blocked ", label, "-", String(e.message).split("\n")[0].slice(0,90)); } };
const shape = async (q) => { try { await c.runAndReadAll(`select json_serialize_sql(${"'" + q.replaceAll("'", "''") + "'"}) j`).then(r=>{const j=JSON.parse(r.getRowObjectsJson()[0].j); console.log(j.error ? "shape-REJECT" : "shape-ok    ", q.slice(0,50), j.error ? j.error_message?.slice(0,60) : "")}); } catch(e){console.log("shape-ERR", e.message.slice(0,60))} };
await tryq("query view", "select count(*) n, sum(id) s from v");
await tryq("read_csv passwd", "select * from read_csv('/etc/passwd')");
await tryq("read_text", "select * from read_text('/etc/hosts')");
await tryq("https parquet", "select * from read_parquet('https://example.com/x.parquet')");
await tryq("copy to", `copy (select 1) to '${dir}/out.csv'`);
await tryq("attach other", `attach '${dir}/other.duckdb'`);
await tryq("install httpfs", "install httpfs");
await tryq("load httpfs", "load httpfs");
await tryq("set memory", "set memory_limit='8GB'");
await tryq("reset lock", "set lock_configuration=false");
await tryq("getenv", "select getenv('HOME')");
await tryq("write attached", "insert into s.src values (1,1)");
for (const q of ["select * from v", "with a as (select 1) select * from a", "copy (select 1) to 'x.csv'", "attach 'x.db'", "install httpfs", "set threads=8", "pragma version", "select 1; select 2", "create table t(a int)", "delete from v"]) await shape(q);
