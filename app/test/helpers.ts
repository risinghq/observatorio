import { Database } from "bun:sqlite";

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

export async function d1Db(): Promise<AppDatabase> {
  const mf = new Miniflare({
    modules: true,
    script: "export default {}",
    compatibilityDate: "2026-08-01",
    d1Databases: ["DB"],
  });
  const d1 = await mf.getD1Database("DB");
  await applyMigrations(d1);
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

export { createApp };
