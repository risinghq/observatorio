import type { Database } from "bun:sqlite";

import { addColumns } from "./columns.ts";
import { calledGroup, groupKey } from "./group-names.ts";
import { PEOPLE, type People } from "./incidents.ts";
import { fold, type Places } from "./places.ts";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS places (
  ubigeo TEXT PRIMARY KEY,
  name TEXT NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS acts (
  id INTEGER PRIMARY KEY,
  crime TEXT NOT NULL,
  outcome TEXT NOT NULL,
  date TEXT NOT NULL,
  dated INTEGER NOT NULL,
  ubigeo TEXT,
  summary TEXT NOT NULL,
  method TEXT,
  weapon TEXT,
  target TEXT,
  spot TEXT,
  people TEXT,
  stories INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS acts_date ON acts (date);
CREATE INDEX IF NOT EXISTS acts_ubigeo ON acts (ubigeo);
CREATE TABLE IF NOT EXISTS act_incidents (
  incident_id INTEGER PRIMARY KEY REFERENCES incidents (id),
  act_id INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS act_incidents_act ON act_incidents (act_id);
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
  PRIMARY KEY (act_id, group_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS act_groups_group ON act_groups (group_id);
`;

type Row = {
  id: number;
  article_id: number;
  published: string;
  crime: string;
  outcome: string;
  date: string | null;
  department: string | null;
  province: string | null;
  district: string | null;
  summary: string;
  method: string | null;
  weapon: string | null;
  target: string | null;
  spot: string | null;
  people: string | null;
};
type Incident = Row & { ubigeo: string | null; day: number; words: string[] };

const WINDOW_DAYS = 7;
/** Weight of a word two summaries share, against all the words they use. */
const SAME_ACT = 0.3;
const SAME_ACT_SAME_DISTRICT = 0.2;
const SAME_ACT_OTHER_DISTRICT = 0.45;

/** Strongest first: an act keeps one role for each group. */
const ROLE_RANK = ["autor", "presunto_autor", "victima", "rival", "mencionado"];

/** The stem is the first six letters: it joins "asaltaron" and "asalto". */
const words = (summary: string) => [
  ...new Set(
    fold(summary)
      .split(" ")
      .filter((w) => w.length > 3 || /^\d+$/.test(w))
      .map((w) => w.slice(0, 6)),
  ),
];

const day = (iso: string) => Date.parse(iso.slice(0, 10)) / 86_400_000;

function likeness(a: Incident, b: Incident, weight: Map<string, number>) {
  const other = new Set(b.words);
  let shared = 0;
  let all = 0;
  for (const w of a.words) {
    const value = weight.get(w)!;
    all += value;
    if (other.delete(w)) shared += value;
  }
  for (const w of other) all += weight.get(w)!;
  return all ? shared / all : 0;
}

function sameAct(a: Incident, b: Incident, weight: Map<string, number>) {
  if (a.article_id === b.article_id) return false;
  const districts = a.ubigeo?.length === 6 && b.ubigeo?.length === 6;
  const needed = !districts
    ? SAME_ACT
    : a.ubigeo === b.ubigeo
      ? SAME_ACT_SAME_DISTRICT
      : SAME_ACT_OTHER_DISTRICT;
  return likeness(a, b, weight) >= needed;
}

/** Sets of incidents that tell the same act. */
function cluster(incidents: Incident[]): Incident[][] {
  const uses = new Map<string, number>();
  for (const i of incidents)
    for (const w of i.words) uses.set(w, (uses.get(w) ?? 0) + 1);
  const weight = new Map(
    [...uses].map(([w, n]) => [w, Math.log(1 + incidents.length / n)]),
  );
  const parent = new Map(incidents.map((i) => [i.id, i.id]));
  const root = (id: number): number => {
    let at = id;
    while (parent.get(at) !== at) {
      parent.set(at, parent.get(parent.get(at)!)!);
      at = parent.get(at)!;
    }
    return at;
  };
  const byDepartment = Map.groupBy(
    incidents,
    (i) => i.ubigeo?.slice(0, 2) ?? "",
  );
  for (const rows of byDepartment.values()) {
    rows.sort((a, b) => a.day - b.day);
    rows.forEach((a, at) => {
      for (let j = at + 1; j < rows.length; j++) {
        const b = rows[j]!;
        if (b.day - a.day > WINDOW_DAYS) break;
        if (!sameAct(a, b, weight)) continue;
        const [x, y] = [root(a.id), root(b.id)];
        parent.set(Math.max(x, y), Math.min(x, y));
      }
    });
  }
  return [...Map.groupBy(incidents, (i) => root(i.id)).values()];
}

function mostUsed<T>(values: T[]): T {
  const counts = new Map<T, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]![0];
}

/** Stories disagree on a count: most of them win, and the higher on a tie. */
function countPeople(incidents: Incident[]): People {
  const told = incidents.map((i) => JSON.parse(i.people ?? "{}") as People);
  return Object.fromEntries(
    PEOPLE.flatMap((part) => {
      const counts = told.flatMap((p) => p[part] ?? []).sort((a, b) => b - a);
      return counts.length ? [[part, mostUsed(counts)]] : [];
    }),
  );
}

function describe(incidents: Incident[]) {
  const facts = (i: Incident) =>
    [i.date, i.method, i.weapon, i.district].filter(Boolean).length;
  const best = incidents.toSorted(
    (a, b) => facts(b) - facts(a) || b.summary.length - a.summary.length,
  )[0]!;
  const dates = incidents.flatMap((i) => i.date ?? []).sort();
  const places = incidents.flatMap((i) => i.ubigeo ?? []);
  const finest = Math.max(0, ...places.map((p) => p.length));
  const named = incidents.map((i) => i.crime).filter((c) => c !== "otro");
  const targets = incidents.flatMap((i) => i.target ?? []);
  const lines = targets.filter((t) => t !== "otro" && t !== "particular");
  return {
    id: Math.min(...incidents.map((i) => i.id)),
    crime: named.length ? mostUsed(named) : "otro",
    outcome: incidents.some((i) => i.outcome === "captura")
      ? "captura"
      : mostUsed(incidents.map((i) => i.outcome)),
    date: dates.length
      ? mostUsed(dates)
      : incidents.map((i) => i.published).sort()[0]!,
    dated: dates.length ? 1 : 0,
    ubigeo: finest ? mostUsed(places.filter((p) => p.length === finest)) : null,
    summary: best.summary,
    method: best.method ?? incidents.find((i) => i.method)?.method ?? null,
    weapon: best.weapon ?? incidents.find((i) => i.weapon)?.weapon ?? null,
    // One story may say "un hombre" where another says "un transportista".
    target: targets.length ? mostUsed(lines.length ? lines : targets) : null,
    spot: best.spot ?? incidents.find((i) => i.spot)?.spot ?? null,
    people: JSON.stringify(countPeople(incidents)),
    stories: new Set(incidents.map((i) => i.article_id)).size,
  };
}

export function createActTables(db: Database) {
  db.exec(SCHEMA);
  addColumns(db, "acts", { target: "TEXT", spot: "TEXT", people: "TEXT" });
}

/**
 * Rebuilds the acts from the incidents: stories about one act become one row,
 * places become ubigeos and spellings become one group. An act takes the id of
 * its first incident and a group keeps its row, so links stay valid.
 */
export function buildActs(db: Database, places: Places): number {
  createActTables(db);
  const rows = db
    .query<Row, []>(
      `SELECT i.*, coalesce(a.published, substr(a.fetched_at, 1, 10)) published
       FROM incidents i JOIN articles a ON a.id = i.article_id ORDER BY i.id`,
    )
    .all();
  const incidents = rows.map((r) => ({
    ...r,
    ubigeo: places.find(r),
    day: day(r.date ?? r.published),
    words: words(r.summary),
  }));
  const clusters = cluster(incidents);
  db.transaction(() => {
    db.exec(
      "DELETE FROM acts; DELETE FROM act_incidents; DELETE FROM act_groups;",
    );
    const addAct = db.query(
      `INSERT INTO acts (id, crime, outcome, date, dated, ubigeo, summary, method, weapon, target, spot, people, stories)
       VALUES ($id, $crime, $outcome, $date, $dated, $ubigeo, $summary, $method, $weapon, $target, $spot, $people, $stories)`,
    );
    const link = db.query("INSERT INTO act_incidents VALUES (?, ?)");
    for (const told of clusters) {
      const act = describe(told);
      addAct.run(
        Object.fromEntries(Object.entries(act).map(([k, v]) => [`$${k}`, v])),
      );
      for (const i of told) link.run(i.id, act.id);
    }
    linkGroups(db);
    const name = db.query("INSERT OR REPLACE INTO places VALUES (?, ?)");
    for (const p of places.spelled(incidents)) name.run(...p);
  })();
  return clusters.length;
}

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
    db.query("DELETE FROM groups WHERE id = ?").run(id);
  }
}

function linkGroups(db: Database) {
  renewKeys(db);
  const named = db
    .query<{ act: number; name: string; role: string; article: number }, []>(
      `SELECT act_id act, name, role, article_id article FROM incident_groups
       JOIN act_incidents USING (incident_id) JOIN incidents ON incidents.id = incident_id`,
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
  const byKey = Map.groupBy(named, (n) => groupKey(n.name));
  const add = db.query<{ id: number }, [string, string]>(
    `INSERT INTO groups (key, name) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET name = excluded.name
     RETURNING coalesce(joined_to, id) id`,
  );
  const link = db.query(
    `INSERT INTO act_groups VALUES (?, ?, ?) ON CONFLICT DO NOTHING`,
  );
  const links: [number, number, string][] = [];
  for (const [key, uses] of byKey) {
    if (!key) continue;
    if (
      !joined.has(key) &&
      !uses.some((u) => calledGroup(u.name, story.get(u.article)!.told))
    ) {
      drop.run(key);
      continue;
    }
    const { id } = add.get(key, mostUsed(uses.map((u) => u.name)))!;
    for (const u of uses) links.push([u.act, id, u.role]);
  }
  links.sort((a, b) => ROLE_RANK.indexOf(a[2]) - ROLE_RANK.indexOf(b[2]));
  for (const l of links) link.run(...l);
}
