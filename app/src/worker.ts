import { Hono } from "hono";

import { createApi } from "./api.ts";
import { resolveConfig, type Config } from "./config.ts";
import { openDatabase } from "./db/index.ts";
import { r2Series } from "./series.ts";

type Bindings = {
  DB: D1Database;
  ASSETS: Fetcher;
  SERIES?: R2Bucket;
  ALLOW_PERSONS?: string;
  LOCAL_ADMIN_EMAIL?: string;
  CF_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  CF_CERTS_URL?: string;
};

function configKey(config: Config): string {
  return [
    config.allowPersons,
    config.localAdminEmail,
    config.cfTeamDomain,
    config.cfAccessAud,
    config.cfCertsUrl,
  ].join("|");
}

let isolate: { key: string; app: Hono } | null = null;

export default {
  fetch(request: Request, env: Bindings, ctx: ExecutionContext) {
    const config = resolveConfig("cloud", env);
    const key = configKey(config);
    if (!isolate || isolate.key !== key) {
      const db = openDatabase(env.DB);
      const app = new Hono();
      app.route(
        "/api/v1",
        createApi(
          db,
          config,
          undefined,
          env.SERIES ? r2Series(env.SERIES) : undefined,
        ),
      );
      app.all("*", (c) => env.ASSETS.fetch(c.req.raw));
      isolate = { key, app };
    }
    return isolate.app.fetch(request, env as never, ctx);
  },
} satisfies ExportedHandler<Bindings>;
