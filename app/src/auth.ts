import { eq } from "drizzle-orm";
import type { MiddlewareHandler } from "hono";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

import type { Config } from "./config.ts";
import type { AppDatabase } from "./db/index.ts";
import { users, type UserRole } from "./db/schema.ts";

export type AuthUser = { email: string; role: UserRole };

export type AppEnv = { Variables: { user: AuthUser } };

const ROLE_RANK: Record<UserRole, number> = {
  reader: 1,
  analyst: 2,
  supervisor: 3,
  admin: 4,
};

export function hasRole(user: AuthUser, min: UserRole): boolean {
  return ROLE_RANK[user.role] >= ROLE_RANK[min];
}

export type AccessVerifier = (request: Request) => Promise<string | null>;

export function cloudflareAccessVerifier(config: Config): AccessVerifier {
  const jwks: JWTVerifyGetKey | null = config.cfCertsUrl
    ? createRemoteJWKSet(new URL(config.cfCertsUrl))
    : null;

  return async (request) => {
    if (!jwks || !config.cfAccessAud || !config.cfTeamDomain) return null;
    const token =
      request.headers.get("Cf-Access-Jwt-Assertion") ??
      readCookie(request.headers.get("cookie"), "CF_Authorization");
    if (!token) return null;
    try {
      await jwtVerify(token, jwks, {
        audience: config.cfAccessAud,
        issuer: `https://${config.cfTeamDomain}.cloudflareaccess.com`,
      });
    } catch {
      return null;
    }
    return request.headers.get("Cf-Access-Authenticated-User-Email");
  };
}

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return rest.join("=");
  }
  return null;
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

export function auth(
  db: AppDatabase,
  config: Config,
  verify: AccessVerifier = cloudflareAccessVerifier(config),
): MiddlewareHandler {
  return async (c, next) => {
    const email =
      config.mode === "local"
        ? config.localAdminEmail
        : await verify(c.req.raw);
    const user = email ? await lookupUser(db, email) : null;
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
