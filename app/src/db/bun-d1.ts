import { Database } from "bun:sqlite";

type BindValue = string | number | bigint | null | Uint8Array;

function normalize(value: unknown): BindValue {
  if (value === undefined || value === null) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "bigint" ||
    value instanceof Uint8Array
  ) {
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  throw new Error(`Unsupported bind value: ${typeof value}`);
}

class BunD1Statement implements D1PreparedStatement {
  constructor(
    private readonly db: Database,
    private readonly sql: string,
    private readonly params: unknown[] = [],
  ) {}

  bind(...values: unknown[]): D1PreparedStatement {
    return new BunD1Statement(this.db, this.sql, values);
  }

  private bound(): BindValue[] {
    return this.params.map(normalize);
  }

  execSync(): D1Result<unknown> {
    const start = Date.now();
    const stmt = this.db.prepare(this.sql);
    const returnsRows =
      /^\s*(select|with|pragma|explain|values)\b/i.test(this.sql) ||
      /\breturning\b/i.test(this.sql);
    if (returnsRows) {
      const results = stmt.all(...this.bound());
      return {
        results,
        success: true,
        meta: {
          duration: Date.now() - start,
          changes: 0,
          rows_read: results.length,
          rows_written: 0,
        } as D1Result<unknown>["meta"],
      };
    }
    const info = stmt.run(...this.bound());
    return {
      results: [],
      success: true,
      meta: {
        duration: Date.now() - start,
        changes: Number(info.changes),
        last_row_id: Number(info.lastInsertRowid),
        rows_read: 0,
        rows_written: Number(info.changes),
      } as D1Result<unknown>["meta"],
    };
  }

  async first<T = unknown>(colName?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.bound()) as Record<
      string,
      unknown
    > | null;
    if (!row) return null;
    if (colName !== undefined) return (row[colName] as T) ?? null;
    return row as T;
  }

  async all<T = unknown>(): Promise<D1Result<T>> {
    return this.execSync() as D1Result<T>;
  }

  async run<T = unknown>(): Promise<D1Result<T>> {
    return this.execSync() as D1Result<T>;
  }

  async raw<T = unknown[]>(options: {
    columnNames: true;
  }): Promise<[string[], ...T[]]>;
  async raw<T = unknown[]>(options?: { columnNames?: false }): Promise<T[]>;
  async raw<T = unknown[]>(options?: {
    columnNames?: boolean;
  }): Promise<T[] | [string[], ...T[]]> {
    const stmt = this.db.prepare(this.sql);
    const rows = stmt.values(...this.bound()) as unknown[][];
    if (options?.columnNames) {
      const cols = stmt.columnNames ?? [];
      return [cols, ...rows] as [string[], ...T[]];
    }
    return rows as T[];
  }
}

export class BunSqliteD1 implements D1Database {
  constructor(readonly sqlite: Database) {}

  prepare(query: string): D1PreparedStatement {
    return new BunD1Statement(this.sqlite, query);
  }

  async exec(query: string): Promise<D1ExecResult> {
    const start = Date.now();
    this.sqlite.exec(query);
    return { count: query.split(";").length - 1, duration: Date.now() - start };
  }

  async batch<T = unknown>(
    statements: D1PreparedStatement[],
  ): Promise<D1Result<T>[]> {
    return this.sqlite.transaction(() =>
      statements.map(
        (s) => (s as unknown as BunD1Statement).execSync() as D1Result<T>,
      ),
    )();
  }

  withSession(): D1DatabaseSession {
    return this as unknown as D1DatabaseSession;
  }

  async dump(): Promise<ArrayBuffer> {
    const bytes = this.sqlite.serialize();
    return bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
  }
}
