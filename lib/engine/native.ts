// Native DuckDB adapter (server worker and tests). Never imported by client code.
import { DuckDBInstance, type DuckDBConnection, DuckDBTimestampTZValue } from "@duckdb/node-api";

// Print TIMESTAMPTZ in UTC, as the browser does, whatever the host zone (stack-v2 parity).
DuckDBTimestampTZValue.timezoneOffsetInMinutes = 0;
import type { Column } from "@/lib/model/schema";
import { toColumnType } from "@/lib/query/types";
import { nativeCell, type QueryResult } from "./result";

export class NativeEngine {
  private constructor(
    private instance: DuckDBInstance,
    private conn: DuckDBConnection,
  ) {}

  static async open(path = ":memory:"): Promise<NativeEngine> {
    const instance = await DuckDBInstance.create(path);
    const conn = await instance.connect();
    await conn.run("SET TimeZone = 'UTC'"); // same TIMESTAMPTZ text as the browser

    return new NativeEngine(instance, conn);
  }

  async run(sql: string): Promise<void> {
    await this.conn.run(sql);
  }

  async query(sql: string): Promise<QueryResult> {
    const reader = await this.conn.runAndReadAll(sql);
    const names = reader.columnNames();
    const types = reader.columnTypes();
    const columns: Column[] = names.map((name, i) => {
      const rawType = types[i]!.toString();
      return { name, type: toColumnType(rawType), rawType };
    });
    const rows = reader.getRows().map((r) => r.map(nativeCell));
    return { columns, rows };
  }

  async describe(sql: string): Promise<Column[]> {
    return (await this.query(sql)).columns;
  }

  close(): void {
    this.conn.closeSync();
    this.instance.closeSync();
  }
}

