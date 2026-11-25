import { and, eq, gt, lte } from "drizzle-orm";

import type { AppDatabase } from "./db/index.ts";
import {
  challenges,
  invites,
  passkeys,
  sessions,
  users,
  type UserRole,
} from "./db/schema.ts";
import type { Credential } from "./passkeys.ts";
import { newToken, tokenHash } from "./secrets.ts";

const DAY = 24 * 60 * 60 * 1000;
export const SESSION_TTL = 30 * DAY;
export const INVITE_TTL = 7 * DAY;
export const CHALLENGE_TTL = 5 * 60 * 1000;

export type UserStatus = "active" | "invited" | "none";

export type UserRow = {
  email: string;
  name: string | null;
  role: UserRole;
  status: UserStatus;
};

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function createSession(
  db: AppDatabase,
  email: string,
  now: number,
): Promise<string> {
  const token = newToken();
  await db.batch([
    db.delete(sessions).where(lte(sessions.expiresAt, now)),
    db.insert(sessions).values({
      tokenHash: await tokenHash(token),
      email,
      expiresAt: now + SESSION_TTL,
    }),
  ]);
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

// Spends the link on a new passkey and opens a session. The delete is the
// spend, so two answers to one link make at most one passkey. A user who
// already has passkeys keeps them: a new link adds a device.
export async function acceptInvite(
  db: AppDatabase,
  token: string,
  credential: Credential,
  now: number,
): Promise<string | null> {
  const [spent] = await db
    .delete(invites)
    .where(
      and(
        eq(invites.tokenHash, await tokenHash(token)),
        gt(invites.expiresAt, now),
      ),
    )
    .returning({ email: invites.email });
  if (!spent) return null;
  await db
    .insert(passkeys)
    .values({ ...credential, email: spent.email, createdAt: now });
  return createSession(db, spent.email, now);
}

export async function findPasskey(
  db: AppDatabase,
  id: string,
): Promise<(Credential & { email: string }) | null> {
  const row = await db
    .select({
      id: passkeys.id,
      email: passkeys.email,
      publicKey: passkeys.publicKey,
      counter: passkeys.counter,
      transports: passkeys.transports,
    })
    .from(passkeys)
    .where(eq(passkeys.id, id))
    .get();
  return row ?? null;
}

export async function touchPasskey(
  db: AppDatabase,
  id: string,
  counter: number,
  now: number,
) {
  await db
    .update(passkeys)
    .set({ counter, lastUsedAt: now })
    .where(eq(passkeys.id, id));
}

// Stores a WebAuthn challenge and returns the id the browser sends back.
export async function saveChallenge(
  db: AppDatabase,
  challenge: string,
  now: number,
): Promise<string> {
  const id = newToken();
  await db.batch([
    db.delete(challenges).where(lte(challenges.expiresAt, now)),
    db
      .insert(challenges)
      .values({ id, challenge, expiresAt: now + CHALLENGE_TTL }),
  ]);
  return id;
}

// Returns a live challenge and deletes it, so each is answered once.
export async function takeChallenge(
  db: AppDatabase,
  id: string,
  now: number,
): Promise<string | null> {
  const [row] = await db
    .delete(challenges)
    .where(and(eq(challenges.id, id), gt(challenges.expiresAt, now)))
    .returning({ challenge: challenges.challenge });
  return row?.challenge ?? null;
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
  const [rows, keys, pending] = await Promise.all([
    db
      .select({ email: users.email, name: users.name, role: users.role })
      .from(users)
      .orderBy(users.email),
    db.selectDistinct({ email: passkeys.email }).from(passkeys),
    db
      .select({ email: invites.email })
      .from(invites)
      .where(gt(invites.expiresAt, now)),
  ]);
  const active = new Set(keys.map((k) => k.email));
  const invited = new Set(pending.map((p) => p.email));
  return rows.map((u) => ({
    ...u,
    status: active.has(u.email)
      ? "active"
      : invited.has(u.email)
        ? "invited"
        : "none",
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
    db.delete(passkeys).where(eq(passkeys.email, email)),
    db.delete(invites).where(eq(invites.email, email)),
    db.delete(sessions).where(eq(sessions.email, email)),
  ]);
}
