export type RuntimeMode = "local" | "cloud";

export type Config = {
  mode: RuntimeMode;
  allowPersons: boolean;
  dbPath: string;
  port: number;
  localAdminEmail: string;
  catalogsDir: string | null;
  seriesDir: string;
  cfTeamDomain: string | null;
  cfAccessAud: string | null;
  cfCertsUrl: string | null;
};

type Env = Record<string, unknown>;

function str(env: Env, key: string): string | undefined {
  const v = env[key];
  return typeof v === "string" ? v : undefined;
}

export function resolveConfig(mode: RuntimeMode, env: Env): Config {
  const cfTeamDomain = str(env, "CF_TEAM_DOMAIN") ?? null;
  return {
    mode,
    allowPersons: str(env, "ALLOW_PERSONS") === "true",
    dbPath: str(env, "DB_PATH") ?? "observatorio.db",
    port: Number(str(env, "PORT") ?? 3000),
    localAdminEmail:
      str(env, "LOCAL_ADMIN_EMAIL") ?? "admin@observatorio.local",
    catalogsDir: str(env, "CATALOGS_DIR") ?? null,
    seriesDir: str(env, "SERIES_DIR") ?? "series",
    cfTeamDomain,
    cfAccessAud: str(env, "CF_ACCESS_AUD") ?? null,
    cfCertsUrl:
      str(env, "CF_CERTS_URL") ??
      (cfTeamDomain
        ? `https://${cfTeamDomain}.cloudflareaccess.com/cdn-cgi/access/certs`
        : null),
  };
}
