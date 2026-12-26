import type { Database } from "bun:sqlite";

import type { Backing } from "./acts-query.ts";
import { mostUsed } from "./crime.ts";
import { calledGroup, groupKey, namesWithin } from "./group-names.ts";
import { toldApart } from "./same-text.ts";
import { OFFICIAL } from "./sources.ts";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS groups (
  id INTEGER PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  joined_to INTEGER REFERENCES groups (id),
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS act_groups (
  act_id INTEGER NOT NULL,
  group_id INTEGER NOT NULL REFERENCES groups (id),
  role TEXT NOT NULL,
  backing TEXT,
  PRIMARY KEY (act_id, group_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS act_groups_group ON act_groups (group_id);
CREATE TABLE IF NOT EXISTS group_families (
  head_id INTEGER NOT NULL REFERENCES groups (id),
  member_id INTEGER NOT NULL REFERENCES groups (id),
  PRIMARY KEY (head_id, member_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS group_families_member ON group_families (member_id);
`;

export function createGroupTables(db: Database) {
  db.exec(SCHEMA);
}

/** Strongest first: an act keeps one role for each group. */
const ROLE_RANK = ["autor", "presunto_autor", "victima", "rival", "mencionado"];

/**
 * Moves the groups saved under another key rule to today's. Two rows that now
 * share a key become the one that holds it, with what an analyst decided on
 * either.
 */
function renewKeys(db: Database) {
  type Saved = {
    id: number;
    key: string;
    name: string;
    joined_to: number | null;
    hidden: number;
  };
  const byKey = db.query<Saved, [string]>("SELECT * FROM groups WHERE key = ?");
  const byId = db.query<Saved, [number]>("SELECT * FROM groups WHERE id = ?");
  const old = db
    .query<Saved, []>("SELECT * FROM groups ORDER BY id")
    .all()
    .filter((g) => groupKey(g.name) && groupKey(g.name) !== g.key);
  for (const { id, name } of old) {
    const same = byKey.get(groupKey(name));
    if (!same) {
      db.query("UPDATE groups SET key = ? WHERE id = ?").run(
        groupKey(name),
        id,
      );
      continue;
    }
    const gone = byId.get(id)!;
    const joined =
      [same.joined_to, gone.joined_to].find(
        (to) => to && to !== id && to !== same.id,
      ) ?? null;
    db.query("UPDATE groups SET joined_to = ?, hidden = ? WHERE id = ?").run(
      joined,
      Math.max(same.hidden, gone.hidden),
      same.id,
    );
    db.query(
      "UPDATE groups SET joined_to = ?1 WHERE joined_to IN (?2, ?3) AND id <> ?1",
    ).run(joined ?? same.id, id, same.id);
    db.query("DELETE FROM act_groups WHERE group_id = ?").run(id);
    db.query("DELETE FROM groups WHERE id = ?").run(id);
  }
}

/** Keeps a group for every name that some story presents as one. */
export function nameGroups(db: Database) {
  renewKeys(db);
  const named = db
    .query<{ name: string; article: number }, []>(
      `SELECT name, article_id article FROM incident_groups
       JOIN incidents ON incidents.id = incident_id`,
    )
    .all();
  const story = db.query<{ told: string }, [number]>(
    "SELECT title || char(10) || coalesce(text, '') told FROM articles WHERE id = ?",
  );
  const joined = new Set(
    db
      .query<{ key: string }, []>(
        "SELECT key FROM groups WHERE joined_to IS NOT NULL",
      )
      .all()
      .map((g) => g.key),
  );
  const drop = db.query(
    `DELETE FROM groups WHERE key = ? AND NOT hidden
     AND id NOT IN (SELECT joined_to FROM groups WHERE joined_to IS NOT NULL)`,
  );
  const add = db.query(
    `INSERT INTO groups (key, name) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET name = excluded.name`,
  );
  for (const [key, uses] of Map.groupBy(named, (n) => groupKey(n.name))) {
    if (!key) continue;
    if (
      joined.has(key) ||
      uses.some((u) => calledGroup(u.name, story.get(u.article)!.told))
    )
      add.run(key, mostUsed(uses.map((u) => u.name)));
    else drop.run(key);
  }
}

/**
 * Puts each group under those whose whole name its own name holds. A gang is
 * told of more than what splits from it, so a name with fewer acts heads none.
 * Nor does a nickname such as "Los Malditos", which unrelated bands take: more
 * groups carry it than acts are told of it alone.
 */
function relateNames(db: Database) {
  const groups = db
    .query<{ key: string; id: number; acts: number }, []>(
      `WITH told AS (SELECT group_id, count(*) acts FROM act_groups GROUP BY 1)
       SELECT key, coalesce(joined_to, id) id, coalesce(acts, 0) acts
       FROM groups LEFT JOIN told ON group_id = coalesce(joined_to, id)`,
    )
    .all();
  const byKey = new Map(groups.map((g) => [g.key, g]));
  const add = db.query(
    "INSERT OR IGNORE INTO group_families (head_id, member_id) VALUES (?, ?)",
  );
  const carriers = new Map<(typeof groups)[number], Set<number>>();
  for (const { key, id, acts } of groups)
    for (const name of namesWithin(key)) {
      const head = byKey.get(name);
      if (!head || head.acts <= acts) continue;
      carriers.set(head, (carriers.get(head) ?? new Set()).add(id));
    }

  db.exec("DELETE FROM group_families");
  for (const [head, members] of carriers)
    if (head.acts > members.size)
      for (const member of members) add.run(head.id, member);
}

type Link = {
  act: number;
  group: number;
  role: string;
  outlet: string;
  article: number;
};

/** Links the acts to the groups their stories name: all of them, or some. */
export function linkGroups(db: Database, acts?: number[]) {
  const only = acts ? JSON.stringify(acts) : null;
  const some = "(?1 IS NULL OR act_id IN (SELECT value FROM json_each(?1)))";
  const groups = new Map(
    db
      .query<{ key: string; id: number }, []>(
        "SELECT key, coalesce(joined_to, id) id FROM groups",
      )
      .all()
      .map((g) => [g.key, g.id]),
  );
  const links = db
    .query<Omit<Link, "group"> & { name: string }, [string | null]>(
      `SELECT act_id act, name, role, outlet, article_id article FROM act_members
       JOIN incident_groups USING (incident_id) JOIN incidents ON incidents.id = incident_id
       JOIN articles ON articles.id = article_id WHERE act_id IS NOT NULL AND ${some}`,
    )
    .all(only)
    .flatMap(({ name, ...link }) => {
      const group = groups.get(groupKey(name));
      return group ? [{ ...link, group }] : [];
    });
  const add = db.query(
    "INSERT INTO act_groups (act_id, group_id, role, backing) VALUES (?, ?, ?, ?)",
  );
  // The texts are compared before the transaction, which holds the lock.
  const settled = [
    ...Map.groupBy(links, (l) => `${l.act} ${l.group}`).values(),
  ].map(
    (said) => [said[0]!.act, said[0]!.group, ...settleRole(db, said)] as const,
  );
  db.transaction(() => {
    db.query(`DELETE FROM act_groups WHERE ${some}`).run(only);
    for (const row of settled) add.run(...row);
    relateNames(db);
  }).immediate();
}

const accuses = (role: string) => role === "autor" || role === "presunto_autor";

/** The strongest role the stories give a group in an act, and who gives it. */
function settleRole(
  db: Database,
  said: Link[],
): [role: string, backing: Backing] {
  const role = ROLE_RANK.find((r) => said.some((l) => l.role === r))!;
  const givers = said.filter(
    (l) => l.role === role || (accuses(role) && accuses(l.role)),
  );
  if (givers.some((l) => OFFICIAL.has(l.outlet))) return [role, "oficial"];
  return [role, toldApart(db, givers) ? "varios" : "uno"];
}
