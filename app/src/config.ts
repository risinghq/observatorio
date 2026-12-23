export type Config = {
  /**
   * Where people open the app. Setting it turns the login on, and passkeys are
   * bound to it: behind the tunnel a request arrives as plain HTTP, so the
   * request cannot tell the origin.
   */
  siteOrigin: string | null;
  /** The accounts file. */
  dbPath: string;
  /** The news corpus (docs/news.md). */
  newsDbPath: string;
  /** The outlets' original pages. */
  pagesDbPath: string;
  seriesDir: string;
  hostname: string;
  port: number;
  localAdminEmail: string;
};

export function resolveConfig(env: Record<string, string | undefined>): Config {
  return {
    siteOrigin: env.SITE_ORIGIN ? new URL(env.SITE_ORIGIN).origin : null,
    dbPath: env.DB_PATH ?? "observatorio.db",
    newsDbPath: env.NEWS_DB_PATH ?? "news.db",
    pagesDbPath: env.PAGES_DB_PATH ?? "pages.db",
    seriesDir: env.SERIES_DIR ?? "series",
    hostname: env.HOST ?? "127.0.0.1",
    port: Number(env.PORT ?? 3000),
    localAdminEmail: env.LOCAL_ADMIN_EMAIL ?? "admin@observatorio.local",
  };
}
