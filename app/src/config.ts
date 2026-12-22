export type RuntimeMode = "local" | "cloud";

export type Config = {
  mode: RuntimeMode;
  allowPersons: boolean;
  dbPath: string;
  /** The news corpus (docs/news.md); without it Grupos and Hechos are empty. */
  newsDbPath: string | null;
  port: number;
  localAdminEmail: string;
  catalogsDir: string | null;
  seriesDir: string;
  harvestToken: string | null;
};

type Env = Record<string, unknown>;

function str(env: Env, key: string): string | undefined {
  const v = env[key];
  return typeof v === "string" ? v : undefined;
}

export function resolveConfig(mode: RuntimeMode, env: Env): Config {
  return {
    mode,
    allowPersons: str(env, "ALLOW_PERSONS") === "true",
    dbPath: str(env, "DB_PATH") ?? "observatorio.db",
    newsDbPath: str(env, "NEWS_DB_PATH") ?? null,
    port: Number(str(env, "PORT") ?? 3000),
    localAdminEmail:
      str(env, "LOCAL_ADMIN_EMAIL") ?? "admin@observatorio.local",
    catalogsDir: str(env, "CATALOGS_DIR") ?? null,
    seriesDir: str(env, "SERIES_DIR") ?? "series",
    harvestToken: str(env, "HARVEST_TOKEN") || null,
  };
}
