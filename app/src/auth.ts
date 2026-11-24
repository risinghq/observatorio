import { eq } from "drizzle-orm";
import type { MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";

import { sessionUser } from "./accounts.ts";
import type { Config } from "./config.ts";
import type { AppDatabase } from "./db/index.ts";
import { users, type UserRole } from "./db/schema.ts";

export type AuthUser = { email: string; role: UserRole };

export type AppEnv = { Variables: { user: AuthUser } };

// The __Host- prefix makes the browser refuse the cookie unless it is Secure,
// has Path=/ and no Domain, so a subdomain cannot plant a session.
export const SESSION_COOKIE = "__Host-sesion";

const ROLE_RANK: Record<UserRole, number> = {
  reader: 1,
  analyst: 2,
  supervisor: 3,
  admin: 4,
};

export function hasRole(user: AuthUser, min: UserRole): boolean {
  return ROLE_RANK[user.role] >= ROLE_RANK[min];
}

async function lookupUser(
  db: AppDatabase,
  email: string,
): Promise<AuthUser | null> {
  const row = await db
    .select({ email: users.email, role: users.role })
    .from(users)
    .where(eq(users.email, email))
    .get();
  return row ?? null;
}

export function ensureLocalAdmin(
  db: AppDatabase,
  config: Config,
): Promise<void> {
  return db
    .insert(users)
    .values({
      email: config.localAdminEmail,
      name: "Administrador",
      role: "admin",
    })
    .onConflictDoNothing()
    .then(() => {});
}

// Local mode has one user and no login: the Base build runs on the analyst's
// own machine. The cloud reads the session cookie.
export function auth(db: AppDatabase, config: Config): MiddlewareHandler {
  return async (c, next) => {
    let user: AuthUser | null = null;
    if (config.mode === "local") {
      user = await lookupUser(db, config.localAdminEmail);
    } else {
      const token = getCookie(c, SESSION_COOKIE);
      user = token ? await sessionUser(db, token, Date.now()) : null;
    }
    if (!user) {
      return c.json({ error: "unauthorized" }, 401);
    }
    c.set("user", user);
    await next();
  };
}

export function requireRole(min: UserRole): MiddlewareHandler {
  return async (c, next) => {
    const user = c.get("user") as AuthUser | undefined;
    if (!user || !hasRole(user, min)) {
      return c.json({ error: "forbidden" }, 403);
    }
    await next();
  };
}
