// DuckDB-Wasm's Node build, for parity tests. Same core as the browser bundle.
import { createRequire } from "node:module";
import path from "node:path";
import type { Table } from "apache-arrow";
import { arrowToResult } from "@/lib/engine/arrow";
import type { QueryResult } from "@/lib/engine/result";

const require = createRequire(import.meta.url);

export class WasmEngine {
  private constructor(
    private db: { connect(): { query(sql: string): Table; close(): void }; registerFileText(name: string, text: string): void; registerFileBuffer(name: string, buf: Uint8Array): void },
    private conn: { query(sql: string): Table; close(): void },
  ) {}

  static async open(): Promise<WasmEngine> {
    const duckdb = require("@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs");
    const dir = path.dirname(require.resolve("@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs"));
    const db = await duckdb.createDuckDB(
      { mvp: { mainModule: `${dir}/duckdb-mvp.wasm`, mainWorker: "" }, eh: { mainModule: `${dir}/duckdb-eh.wasm`, mainWorker: "" } },
      new duckdb.VoidLogger(),
      duckdb.NODE_RUNTIME,
    );
    await db.instantiate();
    return new WasmEngine(db, db.connect());
  }

  registerText(name: string, text: string) {
    this.db.registerFileText(name, text);
  }

  async run(sql: string) {
    this.conn.query(sql);
  }

  async query(sql: string): Promise<QueryResult> {
    return arrowToResult(this.conn.query(sql));
  }

  close() {
    this.conn.close();
  }
}
