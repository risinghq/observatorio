import { Database } from "bun:sqlite";

import { Hono } from "hono";

import { createApi } from "./api.ts";
import { ensureLocalAdmin } from "./auth.ts";
import { runCli } from "./cli.ts";
import { resolveConfig } from "./config.ts";
import { BunSqliteD1 } from "./db/bun-d1.ts";
import { applyMigrations, openDatabase } from "./db/index.ts";
import { createActTables } from "./news/acts.ts";
import { createIncidentTables } from "./news/incidents.ts";
import { NewsStore } from "./news/store.ts";
import { dirSeries } from "./series-dir.ts";
import { assets } from "./web-assets.generated.ts";

const config = resolveConfig("local", process.env);

if (await runCli(process.argv.slice(2), config)) {
  process.exit(0);
}

const sqlite = new Database(config.dbPath);
sqlite.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
const d1 = new BunSqliteD1(sqlite);
await applyMigrations(d1);
const db = openDatabase(d1);
await ensureLocalAdmin(db, config);

// Fonts are binary, so every asset is embedded as base64 and decoded once.
const byPath = new Map(
  assets.map((a) => [
    a.path,
    { body: Buffer.from(a.base64, "base64"), type: a.type },
  ]),
);
const index = byPath.get("/index.html");

const app = new Hono();
const news = config.newsDbPath
  ? new NewsStore(config.newsDbPath, "2025-01-01").db
  : undefined;
if (news) {
  createIncidentTables(news);
  createActTables(news);
}
app.route("/api/v1", createApi(db, config, dirSeries(config.seriesDir), news));
app.get("*", (c) => {
  const path = new URL(c.req.url).pathname;
  const asset = byPath.get(path) ?? index;
  if (!asset) {
    return c.text("web no compilado: bun run build:web", 404);
  }
  return c.body(asset.body, 200, { "content-type": asset.type });
});

Bun.serve({ port: config.port, fetch: app.fetch });
console.log(`observatorio escuchando en http://localhost:${config.port}`);
