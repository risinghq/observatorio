import { and, eq, gt, lt } from "drizzle-orm";

import type { AppDatabase } from "./db/index.ts";
import { invites, sessions, users, type UserRole } from "./db/schema.ts";
import {
  burnPasswordCheck,
  hashPassword,
  newToken,
  tokenHash,
  verifyPassword,
} from "./secrets.ts";

const DAY = 24 * 60 * 60 * 1000;
export const SESSION_TTL = 30 * DAY;
export const INVITE_TTL = 7 * DAY;
export const MAX_FAILED_LOGINS = 10;
export const LOCK_TIME = 15 * 60 * 1000;
export const MIN_PASSWORD = 10;

export type UserStatus = "active" | "invited" | "none";

export type UserRow = {
  email: string;
  name: string | null;
  role: UserRole;
  status: UserStatus;
};

export type LoginResult =
  | { ok: true; token: string }
  | { ok: false; error: "invalid_login" | "locked" };

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function createSession(
  db: AppDatabase,
  email: string,
  now: number,
): Promise<string> {
  const token = newToken();
  await db.insert(sessions).values({
    tokenHash: await tokenHash(token),
    email,
    expiresAt: now + SESSION_TTL,
  });
  return token;
}

export async function sessionUser(
  db: AppDatabase,
  token: string,
  now: number,
): Promise<{ email: string; role: UserRole } | null> {
  const row = await db
    .select({ email: users.email, role: users.role })
    .from(sessions)
    .innerJoin(users, eq(users.email, sessions.email))
    .where(
      and(
        eq(sessions.tokenHash, await tokenHash(token)),
        gt(sessions.expiresAt, now),
      ),
    )
    .get();
  return row ?? null;
}

export async function endSession(db: AppDatabase, token: string) {
  await db
    .delete(sessions)
    .where(eq(sessions.tokenHash, await tokenHash(token)));
}

export async function login(
  db: AppDatabase,
  rawEmail: string,
  password: string,
  now: number,
): Promise<LoginResult> {
  const email = normalizeEmail(rawEmail);
  const user = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .get();
  if (!user?.passwordHash) {
    await burnPasswordCheck(password);
    return { ok: false, error: "invalid_login" };
  }
  if (user.lockedUntil !== null && user.lockedUntil > now) {
    return { ok: false, error: "locked" };
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    const failed = user.failedLogins + 1;
    const locks = failed >= MAX_FAILED_LOGINS;
    await db
      .update(users)
      .set({
        failedLogins: locks ? 0 : failed,
        lockedUntil: locks ? now + LOCK_TIME : user.lockedUntil,
      })
      .where(eq(users.email, email));
    return { ok: false, error: locks ? "locked" : "invalid_login" };
  }
  await db
    .update(users)
    .set({ failedLogins: 0, lockedUntil: null })
    .where(eq(users.email, email));
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
  return { ok: true, token: await createSession(db, email, now) };
}

// One live link per user: issuing a link revokes the earlier ones. Null when
// no user has that email.
export async function issueInvite(
  db: AppDatabase,
  email: string,
  now: number,
): Promise<string | null> {
  const known = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.email, email))
    .get();
  if (!known) return null;
  const token = newToken();
  await db.batch([
    db.delete(invites).where(eq(invites.email, email)),
    db.insert(invites).values({
      tokenHash: await tokenHash(token),
      email,
      expiresAt: now + INVITE_TTL,
    }),
  ]);
  return token;
}

export async function inviteEmail(
  db: AppDatabase,
  token: string,
  now: number,
): Promise<string | null> {
  const row = await db
    .select({ email: invites.email })
    .from(invites)
    .where(
      and(
        eq(invites.tokenHash, await tokenHash(token)),
        gt(invites.expiresAt, now),
      ),
    )
    .get();
  return row?.email ?? null;
}

// Setting a password through a link also ends every earlier session, so the
// same link works as a password reset.
export async function acceptInvite(
  db: AppDatabase,
  token: string,
  password: string,
  now: number,
): Promise<string | null> {
  const email = await inviteEmail(db, token, now);
  if (!email) return null;
  const passwordHash = await hashPassword(password);
  await db.batch([
    db
      .update(users)
      .set({ passwordHash, failedLogins: 0, lockedUntil: null })
      .where(eq(users.email, email)),
    db.delete(invites).where(eq(invites.email, email)),
    db.delete(sessions).where(eq(sessions.email, email)),
  ]);
  return createSession(db, email, now);
}

export async function addUser(
  db: AppDatabase,
  user: { email: string; name: string | null; role: UserRole },
): Promise<boolean> {
  const inserted = await db
    .insert(users)
    .values({ ...user, email: normalizeEmail(user.email) })
    .onConflictDoNothing()
    .returning({ email: users.email });
  return inserted.length > 0;
}

export async function listUsers(
  db: AppDatabase,
  now: number,
): Promise<UserRow[]> {
  const [rows, pending] = await Promise.all([
    db
      .select({
        email: users.email,
        name: users.name,
        role: users.role,
        passwordHash: users.passwordHash,
      })
      .from(users)
      .orderBy(users.email),
    db
      .select({ email: invites.email })
      .from(invites)
      .where(gt(invites.expiresAt, now)),
  ]);
  const invited = new Set(pending.map((p) => p.email));
  return rows.map(({ passwordHash, ...u }) => ({
    ...u,
    status: passwordHash ? "active" : invited.has(u.email) ? "invited" : "none",
  }));
}

export async function setRole(
  db: AppDatabase,
  email: string,
  role: UserRole,
): Promise<boolean> {
  const updated = await db
    .update(users)
    .set({ role })
    .where(eq(users.email, email))
    .returning({ email: users.email });
  return updated.length > 0;
}

export async function removeAccess(db: AppDatabase, email: string) {
  await db.batch([
    db
      .update(users)
      .set({ passwordHash: null, failedLogins: 0, lockedUntil: null })
      .where(eq(users.email, email)),
    db.delete(invites).where(eq(invites.email, email)),
    db.delete(sessions).where(eq(sessions.email, email)),
  ]);
}
