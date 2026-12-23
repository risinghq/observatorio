import { existsSync } from "node:fs";
import { join } from "node:path";

import { addUser, openAccounts } from "./accounts.ts";
import { createApp } from "./api.ts";
import { resolveConfig } from "./config.ts";
import { createActTables } from "./news/acts.ts";
import { createIncidentTables } from "./news/incidents.ts";
import { PageStore } from "./news/pages.ts";
import { NewsStore } from "./news/store.ts";

const config = resolveConfig(process.env);

const accounts = openAccounts(config.dbPath);
if (!config.siteOrigin)
  addUser(accounts, {
    email: config.localAdminEmail,
    name: "Administrador",
    role: "admin",
  });

const news = new NewsStore(config.newsDbPath, "2025-01-01").db;
createIncidentTables(news);
createActTables(news);
// The collector and the reader wait minutes for a lock. Here a wait stops every
// page, so an analyst's change fails sooner.
news.exec("PRAGMA busy_timeout = 10000");

// The web build is read once, so a deploy that rewrites it cannot take a file
// from under a page this process already served.
const dist = join(import.meta.dir, "../web/dist");
const assets = new Map<string, { body: ArrayBuffer; type: string }>();
if (existsSync(dist))
  for (const path of new Bun.Glob("**/*").scanSync(dist)) {
    const file = Bun.file(join(dist, path));
    assets.set(`/${path}`, { body: await file.arrayBuffer(), type: file.type });
  }
const index = assets.get("/index.html");

const app = createApp(
  accounts,
  news,
  new PageStore(config.pagesDbPath),
  config,
);
app.get("*", (c) => {
  const path = new URL(c.req.url).pathname;
  const asset = assets.get(path) ?? index;
  if (!asset) return c.text("The web is not built: bun run build", 404);
  return c.body(asset.body, 200, {
    "content-type": asset.type,
    // Vite puts a hash in each asset's name, so only the page itself changes.
    "cache-control": path.startsWith("/assets/")
      ? "public, max-age=31536000, immutable"
      : "no-cache",
  });
});

Bun.serve({ port: config.port, hostname: config.hostname, fetch: app.fetch });
console.log(`observatorio escuchando en http://localhost:${config.port}`);
