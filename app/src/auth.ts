import type { Database } from "bun:sqlite";

import type { MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";

import { findUser, sessionUser, type User, type UserRole } from "./accounts.ts";
import type { Config } from "./config.ts";

export type AppEnv = { Variables: { user: User } };

// The __Host- prefix makes the browser refuse the cookie unless it is Secure,
// has Path=/ and no Domain, so a subdomain cannot plant a session.
export const SESSION_COOKIE = "__Host-sesion";

const ROLE_RANK: Record<UserRole, number> = {
  reader: 1,
  analyst: 2,
  supervisor: 3,
  admin: 4,
};

// Without a site origin the app has one user and no login: it runs on the
// analyst's own machine. With one it reads the session cookie.
export function auth(db: Database, config: Config): MiddlewareHandler {
  return async (c, next) => {
    const token = getCookie(c, SESSION_COOKIE);
    const user = config.siteOrigin
      ? token && sessionUser(db, token, Date.now())
      : findUser(db, config.localAdminEmail);
    if (!user) return c.json({ error: "unauthorized" }, 401);
    c.set("user", user);
    await next();
  };
}

export function requireRole(min: UserRole): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (ROLE_RANK[c.get("user").role] < ROLE_RANK[min])
      return c.json({ error: "forbidden" }, 403);
    await next();
  };
}
