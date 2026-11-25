import { Database } from "bun:sqlite";
import { readdirSync } from "node:fs";

import { Miniflare } from "miniflare";

import { createApp } from "../src/api.ts";
import { loadCatalogDir } from "../src/catalogs.ts";
import { resolveConfig, type Config } from "../src/config.ts";
import { BunSqliteD1 } from "../src/db/bun-d1.ts";
import {
  applyMigrations,
  openDatabase,
  type AppDatabase,
} from "../src/db/index.ts";
import { ensureLocalAdmin } from "../src/auth.ts";
import { getOrCreateDocument, insertEdge, insertNode } from "../src/rules.ts";

export function testConfig(overrides: Partial<Config> = {}): Config {
  return {
    ...resolveConfig("local", {}),
    catalogsDir: "../catalogs",
    ...overrides,
  };
}

export async function sqliteDb(): Promise<AppDatabase> {
  const sqlite = new Database(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  const d1 = new BunSqliteD1(sqlite);
  await applyMigrations(d1);
  return openDatabase(d1);
}

// One Miniflare per test process: each instance starts a workerd with about
// fifteen threads, and one per test exhausted the host's task limit.
// test/setup.ts disposes it after the run.
let miniflare: Miniflare | undefined;

export async function disposeMiniflare() {
  await miniflare?.dispose();
  miniflare = undefined;
}

/** The shared D1, migrated and emptied of rows, so each test starts clean. */
export async function d1Db(): Promise<AppDatabase> {
  miniflare ??= new Miniflare({
    modules: true,
    script: "export default {}",
    compatibilityDate: "2026-08-01",
    d1Databases: ["DB"],
  });
  const d1 = await miniflare.getD1Database("DB");
  await applyMigrations(d1);
  const { results } = await d1
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table'
       AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name != '_migrations'`,
    )
    .all<{ name: string }>();
  await d1.batch([
    d1.prepare("PRAGMA defer_foreign_keys = on"),
    ...results.map((t) => d1.prepare(`DELETE FROM "${t.name}"`)),
  ]);
  return openDatabase(d1);
}

export type Fixture = {
  orgId: number;
  placeId: number;
  eventId: number;
  docId: number;
  edgeId: number;
};

export async function fixture(
  db: AppDatabase,
  config: Config,
): Promise<Fixture> {
  await loadCatalogDir(db, "../catalogs");
  await ensureLocalAdmin(db, config);
  const docId = await getOrCreateDocument(db, {
    ref: "https://example.org/nota-1",
    outlet: "Diario Costero",
    published: "2026-01-15",
    title: "Operativo en el puerto",
    domain: "crimen-organizado",
  });
  const docId2 = await getOrCreateDocument(db, {
    ref: "https://example.org/nota-2",
    outlet: "Radio Andina",
    published: "2026-02-03",
    title: "Fallo en primera instancia",
    domain: "crimen-organizado",
  });
  const orgId = await insertNode(db, config, {
    name: "Clan Norte",
    domain: "crimen-organizado",
    type: "organization",
    departamento: "Callao",
    aliases: ["los del norte"],
  });
  const placeId = await insertNode(db, config, {
    name: "Zona Portuaria",
    domain: "crimen-organizado",
    type: "place",
    departamento: "Callao",
  });
  const eventId = await insertNode(db, config, {
    name: "Hecho de prueba",
    domain: "crimen-organizado",
    type: "extorsion",
    departamento: "Callao",
  });
  const edgeId = await insertEdge(db, {
    sourceId: orgId,
    targetId: placeId,
    domain: "crimen-organizado",
    type: "OPERATES_IN",
    evidence: [
      { documentId: docId2, confidence: "judicial", excerpt: "fallo firme" },
      { documentId: docId, confidence: "prensa", excerpt: "reportaje" },
    ],
  });
  return { orgId, placeId, eventId, docId, edgeId };
}

/** Every catalog's domain, sorted: the order the API lists views in. */
export function catalogDomains(): string[] {
  return readdirSync("../catalogs")
    .filter((file) => file.endsWith(".yaml"))
    .map((file) => file.replace(/\.yaml$/, ""))
    .sort();
}

export { createApp };
