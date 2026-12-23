import type { Database } from "bun:sqlite";

import { addUser, openAccounts } from "../src/accounts.ts";
import { resolveConfig, type Config } from "../src/config.ts";
import { createActTables } from "../src/news/acts.ts";
import { createIncidentTables } from "../src/news/incidents.ts";
import { PageStore } from "../src/news/pages.ts";
import { NewsStore } from "../src/news/store.ts";

export function testConfig(overrides: Partial<Config> = {}): Config {
  return { ...resolveConfig({}), ...overrides };
}

/** An accounts file whose only user is the local administrator. */
export function accountsDb(): Database {
  const db = openAccounts(":memory:");
  addUser(db, {
    email: testConfig().localAdminEmail,
    name: "Administrador",
    role: "admin",
  });
  return db;
}

export function newsDb(path = ":memory:"): Database {
  const { db } = new NewsStore(path, "2025-01-01");
  createIncidentTables(db);
  createActTables(db);
  return db;
}

export const pageStore = (path = ":memory:") => new PageStore(path);
