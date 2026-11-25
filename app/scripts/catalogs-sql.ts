// Prints the catalogs as SQL upserts for the cloud database. The deploy pipes
// it to `wrangler d1 execute`, so D1 holds the catalogs/*.yaml of master.
//
//   bun scripts/catalogs-sql.ts [catalogs-dir]

import { Database } from "bun:sqlite";

import { loadCatalogDir } from "../src/catalogs.ts";
import { BunSqliteD1 } from "../src/db/bun-d1.ts";
import { applyMigrations, openDatabase } from "../src/db/index.ts";

// Each catalog table with its primary key. domain_node_types is rewritten
// whole, as loadCatalogSet does, so a code a catalog drops leaves its domain.
const TABLES: Record<string, string[]> = {
  node_types: ["code"],
  domain_node_types: ["domain", "code"],
  edge_types: ["domain", "code"],
  confidence_levels: ["domain", "code"],
  views: ["domain", "code"],
};
const REWRITTEN = new Set(["domain_node_types"]);

function literal(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number" || typeof v === "bigint") return String(v);
  return `'${String(v).replaceAll("'", "''")}'`;
}

/** The upserts that bring a database's catalog tables to these rows. */
export function catalogSql(sqlite: Database): string {
  const lines: string[] = [];
  for (const [table, key] of Object.entries(TABLES)) {
    if (REWRITTEN.has(table)) lines.push(`DELETE FROM ${table};`);
    const rows = sqlite.query(`SELECT * FROM ${table}`).all() as Record<
      string,
      unknown
    >[];
    for (const row of rows) {
      const cols = Object.keys(row);
      const set = cols
        .filter((c) => !key.includes(c))
        .map((c) => `${c} = excluded.${c}`);
      const conflict =
        set.length > 0 ? `DO UPDATE SET ${set.join(", ")}` : "DO NOTHING";
      lines.push(
        `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols
          .map((c) => literal(row[c]))
          .join(", ")}) ON CONFLICT (${key.join(", ")}) ${conflict};`,
      );
    }
  }
  return lines.join("\n") + "\n";
}

export async function catalogsAsSql(dir: string): Promise<string> {
  const sqlite = new Database(":memory:");
  const d1 = new BunSqliteD1(sqlite);
  await applyMigrations(d1);
  await loadCatalogDir(openDatabase(d1), dir);
  return catalogSql(sqlite);
}

if (import.meta.main) {
  const dir =
    process.argv[2] ?? new URL("../../catalogs/", import.meta.url).pathname;
  process.stdout.write(await catalogsAsSql(dir));
}
