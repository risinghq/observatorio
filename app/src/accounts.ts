import { Database } from "bun:sqlite";

import { createDeskTables } from "./desk.ts";
import type { Credential } from "./passkeys.ts";
import { newToken, tokenHash } from "./secrets.ts";

const DAY = 24 * 60 * 60 * 1000;
export const SESSION_TTL = 30 * DAY;
export const INVITE_TTL = 7 * DAY;
export const CHALLENGE_TTL = 5 * 60 * 1000;

export const USER_ROLES = ["reader", "analyst", "supervisor", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];
export type User = { email: string; role: UserRole };
export type UserStatus = "active" | "invited" | "none";
export type UserRow = User & { name: string | null; status: UserStatus };

/**
 * Sessions and invites store the SHA-256 of their token, so a read of the
 * file cannot sign anyone in. Times are Unix milliseconds. A passkey's id and
 * its COSE public key are base64url.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  email TEXT PRIMARY KEY,
  name TEXT,
  role TEXT NOT NULL DEFAULT 'reader'
    CHECK (role IN ('reader','analyst','supervisor','admin'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL REFERENCES users (email) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS invites (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL REFERENCES users (email) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS passkeys (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL REFERENCES users (email) ON DELETE CASCADE,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL,
  transports TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE TABLE IF NOT EXISTS challenges (
  id TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
`;

/** Accounts live apart from the news file, which can be rebuilt. */
export function openAccounts(path: string): Database {
  const db = new Database(path);
  db.exec(
    "PRAGMA busy_timeout = 10000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;",
  );
  db.exec(SCHEMA);
  createDeskTables(db);
  return db;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function createSession(
  db: Database,
  email: string,
  now: number,
): string {
  const token = newToken();
  db.query("DELETE FROM sessions WHERE expires_at <= ?").run(now);
  db.query("INSERT INTO sessions VALUES (?, ?, ?)").run(
    tokenHash(token),
    email,
    now + SESSION_TTL,
  );
  return token;
}

export function sessionUser(
  db: Database,
  token: string,
  now: number,
): User | null {
  return db
    .query<User, [string, number]>(
      `SELECT users.email, role FROM sessions JOIN users USING (email)
       WHERE token_hash = ? AND expires_at > ?`,
    )
    .get(tokenHash(token), now);
}

export function endSession(db: Database, token: string) {
  db.query("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash(token));
}

export function findUser(db: Database, email: string): User | null {
  return db
    .query<User, [string]>("SELECT email, role FROM users WHERE email = ?")
    .get(email);
}

// One live link per user: issuing a link revokes the earlier ones. Null when
// no user has that email.
export function issueInvite(
  db: Database,
  email: string,
  now: number,
): string | null {
  if (!findUser(db, email)) return null;
  const token = newToken();
  db.transaction(() => {
    db.query("DELETE FROM invites WHERE email = ?").run(email);
    db.query("INSERT INTO invites VALUES (?, ?, ?)").run(
      tokenHash(token),
      email,
      now + INVITE_TTL,
    );
  })();
  return token;
}

export function inviteEmail(
  db: Database,
  token: string,
  now: number,
): string | null {
  const row = db
    .query<{ email: string }, [string, number]>(
      "SELECT email FROM invites WHERE token_hash = ? AND expires_at > ?",
    )
    .get(tokenHash(token), now);
  return row?.email ?? null;
}

// Spends the link on a new passkey and opens a session. The delete is the
// spend, so two answers to one link make at most one passkey. A user who
// already has passkeys keeps them: a new link adds a device.
export function acceptInvite(
  db: Database,
  token: string,
  credential: Credential,
  now: number,
): string | null {
  return db.transaction(() => {
    const spent = db
      .query<{ email: string }, [string, number]>(
        "DELETE FROM invites WHERE token_hash = ? AND expires_at > ? RETURNING email",
      )
      .get(tokenHash(token), now);
    if (!spent) return null;
    db.query(
      `INSERT INTO passkeys (id, email, public_key, counter, transports, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(
      credential.id,
      spent.email,
      credential.publicKey,
      credential.counter,
      JSON.stringify(credential.transports),
      now,
    );
    return createSession(db, spent.email, now);
  })();
}

export function findPasskey(
  db: Database,
  id: string,
): (Credential & { email: string }) | null {
  type Row = Omit<Credential, "transports"> & {
    email: string;
    transports: string;
  };
  const row = db
    .query<Row, [string]>(
      `SELECT id, email, public_key publicKey, counter, transports
       FROM passkeys WHERE id = ?`,
    )
    .get(id);
  return row && { ...row, transports: JSON.parse(row.transports) as string[] };
}

export function touchPasskey(
  db: Database,
  id: string,
  counter: number,
  now: number,
) {
  db.query(
    "UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?",
  ).run(counter, now, id);
}

// Stores a WebAuthn challenge and returns the id the browser sends back.
export function saveChallenge(
  db: Database,
  challenge: string,
  now: number,
): string {
  const id = newToken();
  db.query("DELETE FROM challenges WHERE expires_at <= ?").run(now);
  db.query("INSERT INTO challenges VALUES (?, ?, ?)").run(
    id,
    challenge,
    now + CHALLENGE_TTL,
  );
  return id;
}

// Returns a live challenge and deletes it, so each is answered once.
export function takeChallenge(
  db: Database,
  id: string,
  now: number,
): string | null {
  const row = db
    .query<{ challenge: string }, [string, number]>(
      "DELETE FROM challenges WHERE id = ? AND expires_at > ? RETURNING challenge",
    )
    .get(id, now);
  return row?.challenge ?? null;
}

export function addUser(
  db: Database,
  user: User & { name: string | null },
): boolean {
  return (
    db
      .query("INSERT INTO users VALUES (?, ?, ?) ON CONFLICT DO NOTHING")
      .run(normalizeEmail(user.email), user.name, user.role).changes > 0
  );
}

export function listUsers(db: Database, now: number): UserRow[] {
  return db
    .query<UserRow, [number]>(
      `SELECT email, name, role, CASE
         WHEN email IN (SELECT email FROM passkeys) THEN 'active'
         WHEN email IN (SELECT email FROM invites WHERE expires_at > ?) THEN 'invited'
         ELSE 'none' END status
       FROM users ORDER BY email`,
    )
    .all(now);
}

export function setRole(db: Database, email: string, role: UserRole): boolean {
  return (
    db.query("UPDATE users SET role = ? WHERE email = ?").run(role, email)
      .changes > 0
  );
}

export function removeAccess(db: Database, email: string) {
  db.transaction(() => {
    for (const table of ["passkeys", "invites", "sessions"])
      db.query(`DELETE FROM ${table} WHERE email = ?`).run(email);
  })();
}
