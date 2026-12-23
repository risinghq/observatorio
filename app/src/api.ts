import type { Database } from "bun:sqlite";

import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";

import { sessionRoutes, userRoutes } from "./account-api.ts";
import { auth, type AppEnv } from "./auth.ts";
import type { Config } from "./config.ts";
import { deskRoutes } from "./desk-api.ts";
import { actRoutes } from "./news/acts-api.ts";
import type { PageStore } from "./news/pages.ts";
import { seriesRoutes } from "./series.ts";

export function createApp(
  accounts: Database,
  news: Database,
  pages: PageStore,
  config: Config,
): Hono<AppEnv> {
  const api = new Hono<AppEnv>();

  // Hono runs handlers in the order they are added, so the routes added
  // before auth answer without a session. The series are aggregates of open
  // data, and the public Mapa reads them.
  if (config.siteOrigin)
    api.route("/auth", sessionRoutes(accounts, config.siteOrigin));
  api.route("/series", seriesRoutes(config.seriesDir));

  api.use("/*", auth(accounts, config));

  api.get("/me", (c) =>
    c.json({ user: c.get("user"), login: config.siteOrigin !== null }),
  );
  if (config.siteOrigin)
    api.route("/users", userRoutes(accounts, config.siteOrigin));
  api.route("/", deskRoutes(accounts, news));
  api.route("/", actRoutes(news, pages));

  api.onError((err, c) => {
    if (err instanceof HTTPException) return err.getResponse();
    console.error(err);
    return c.json({ error: "internal" }, 500);
  });

  const app = new Hono<AppEnv>();
  app.route("/api/v1", api);
  return app;
}
