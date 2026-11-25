// Prints the catalogs as SQL upserts for the cloud database. The deploy pipes
// it to `wrangler d1 execute`, so D1 holds the catalogs/*.yaml of master.
//
//   bun scripts/catalogs-sql.ts [catalogs-dir]

import { Database } from "bun:sqlite";

import { loadCatalogDir } from "../src/catalogs.ts";
import { BunSqliteD1 } from "../src/db/bun-d1.ts";
import { applyMigrations, openDatabase } from "../src/db/index.ts";

const TABLES = ["node_types", "edge_types", "confidence_levels", "views"];
const KEY = ["domain", "code"];

function literal(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number" || typeof v === "bigint") return String(v);
  return `'${String(v).replaceAll("'", "''")}'`;
}

/** The upserts that bring a database's catalog tables to these rows. */
export function catalogSql(sqlite: Database): string {
  const lines: string[] = [];
  for (const table of TABLES) {
    const rows = sqlite.query(`SELECT * FROM ${table}`).all() as Record<
      string,
      unknown
    >[];
    for (const row of rows) {
      const cols = Object.keys(row);
      const set = cols
        .filter((c) => !KEY.includes(c))
        .map((c) => `${c} = excluded.${c}`);
      lines.push(
        `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols
          .map((c) => literal(row[c]))
          .join(
            ", ",
          )}) ON CONFLICT (${KEY.join(", ")}) DO UPDATE SET ${set.join(", ")};`,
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
