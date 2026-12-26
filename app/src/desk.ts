import type { Database } from "bun:sqlite";

/** What a user can follow: one case, or any mix of the other filters. */
const FOLLOWED = [
  "hechos",
  "place",
  "crime",
  "group",
  "target",
  "arms",
] as const;

/**
 * What each user keeps between visits. `query` is a search in the form of
 * `followedQuery`, and `act_id` is an act of the news file.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS follows (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL REFERENCES users (email) ON DELETE CASCADE,
  query TEXT NOT NULL,
  UNIQUE (email, query)
);
CREATE TABLE IF NOT EXISTS picks (
  email TEXT NOT NULL REFERENCES users (email) ON DELETE CASCADE,
  act_id INTEGER NOT NULL,
  PRIMARY KEY (email, act_id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS visits (
  email TEXT PRIMARY KEY REFERENCES users (email) ON DELETE CASCADE,
  seen_until TEXT NOT NULL
);
`;

export function createDeskTables(db: Database) {
  db.exec(SCHEMA);
}

/** The filters of a search in one order, so a search is followed once. */
export function followedQuery(query: Record<string, string>): string {
  const params = new URLSearchParams();
  for (const key of FOLLOWED) if (query[key]) params.set(key, query[key]);
  return params.toString();
}

export const follows = (db: Database, email: string): string[] =>
  db
    .query<{ query: string }, [string]>(
      "SELECT query FROM follows WHERE email = ? ORDER BY id",
    )
    .all(email)
    .map((f) => f.query);

export function follow(db: Database, email: string, query: string) {
  db.query("INSERT OR IGNORE INTO follows (email, query) VALUES (?, ?)").run(
    email,
    query,
  );
}

export function unfollow(db: Database, email: string, query: string) {
  db.query("DELETE FROM follows WHERE email = ? AND query = ?").run(
    email,
    query,
  );
}

export const picks = (db: Database, email: string): number[] =>
  db
    .query<{ act_id: number }, [string]>(
      "SELECT act_id FROM picks WHERE email = ? ORDER BY act_id",
    )
    .all(email)
    .map((p) => p.act_id);

/** Replaces the acts the user chose for a brief. */
export function savePicks(db: Database, email: string, acts: number[]) {
  const add = db.query(
    "INSERT OR IGNORE INTO picks (email, act_id) VALUES (?, ?)",
  );
  db.transaction(() => {
    db.query("DELETE FROM picks WHERE email = ?").run(email);
    for (const act of acts) add.run(email, act);
  })();
}

export const seenUntil = (db: Database, email: string): string | null =>
  db
    .query<{ seen_until: string }, [string]>(
      "SELECT seen_until FROM visits WHERE email = ?",
    )
    .get(email)?.seen_until ?? null;

export function markSeen(db: Database, email: string, until: string) {
  db.query(
    "INSERT OR REPLACE INTO visits (email, seen_until) VALUES (?, ?)",
  ).run(email, until);
}
