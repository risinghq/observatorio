import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";

import { loadCatalogDir } from "../src/catalogs.ts";
import { BunSqliteD1 } from "../src/db/bun-d1.ts";
import { applyMigrations, openDatabase } from "../src/db/index.ts";
import { catalogsAsSql } from "../scripts/catalogs-sql.ts";

const TABLES = [
  "node_types",
  "domain_node_types",
  "edge_types",
  "confidence_levels",
  "views",
];

async function migrated(): Promise<Database> {
  const sqlite = new Database(":memory:");
  await applyMigrations(new BunSqliteD1(sqlite));
  return sqlite;
}

const rows = (db: Database) =>
  TABLES.map((t) => db.query(`SELECT * FROM ${t} ORDER BY 1, 2`).all());

describe("catalogs as SQL", () => {
  test("applying it twice gives the tables the loader writes", async () => {
    const sql = await catalogsAsSql("../catalogs");
    const cloud = await migrated();
    cloud.exec(sql);
    cloud.exec(sql);

    const local = await migrated();
    await loadCatalogDir(openDatabase(new BunSqliteD1(local)), "../catalogs");

    expect(rows(cloud)[0]!.length).toBeGreaterThan(0);
    expect(rows(cloud)).toEqual(rows(local));
  });
});
