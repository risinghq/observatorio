import type { Database } from "bun:sqlite";

import type { Backing } from "./acts-query.ts";
import { createApartTable, readApart } from "./apart.ts";
import { addColumns } from "./columns.ts";
import { describeCrime, mostUsed, type Telling } from "./crime.ts";
import { calledGroup, groupKey } from "./group-names.ts";
import { joinSteps } from "./join-steps.ts";
import { fold, type Places } from "./places.ts";
import { createLinkTables, readCompared } from "./same-crime.ts";
import { Sets } from "./sets.ts";
import { OFFICIAL } from "./sources.ts";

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
  stories INTEGER NOT NULL,
  moved TEXT,
  told TEXT,
  arms TEXT
);
CREATE INDEX IF NOT EXISTS acts_date ON acts (date);
CREATE INDEX IF NOT EXISTS acts_ubigeo ON acts (ubigeo);
CREATE TABLE IF NOT EXISTS act_incidents (
  incident_id INTEGER PRIMARY KEY REFERENCES incidents (id),
  act_id INTEGER NOT NULL,
  step_id INTEGER
);
CREATE INDEX IF NOT EXISTS act_incidents_act ON act_incidents (act_id);
CREATE TABLE IF NOT EXISTS act_steps (
  id INTEGER PRIMARY KEY,
  act_id INTEGER NOT NULL,
  outcome TEXT NOT NULL,
  date TEXT NOT NULL,
  dated INTEGER NOT NULL,
  summary TEXT NOT NULL,
  stories INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS act_steps_act ON act_steps (act_id);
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
`;

type Row = Omit<Telling, "ubigeo"> & {
  department: string | null;
  province: string | null;
};
type Incident = Telling & { day: number; words: string[] };

/**
 * When the reader says the crime happened. The month alone says nothing of a
 * new crime: its story's day is closer.
 */
const crimeTime = (i: Row): [number, string][] =>
  i.happened &&
  i.happened <= i.published.slice(0, i.happened.length) &&
  !(
    i.news === "nuevo" &&
    i.happened.length < 10 &&
    i.published.startsWith(i.happened)
  )
    ? [[i.id, i.happened]]
    : [];

/** A story that only recalls a crime, and not when, tells no act. */
const undatedMemory = (i: Row) =>
  i.news === "recuerdo" && !i.happened && !i.date;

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

/** Sets of incidents that tell the same moment of a crime. */
function cluster(
  incidents: Incident[],
  apart: [number, number][],
): Incident[][] {
  const uses = new Map<string, number>();
  for (const i of incidents)
    for (const w of i.words) uses.set(w, (uses.get(w) ?? 0) + 1);
  const weight = new Map(
    [...uses].map(([w, n]) => [w, Math.log(1 + incidents.length / n)]),
  );
  const sets = new Sets(apart);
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
        if (sameAct(a, b, weight)) sets.join(a.id, b.id);
      }
    });
  }
  return [...Map.groupBy(incidents, (i) => sets.root(i.id)).values()];
}

export function createActTables(db: Database) {
  db.exec(SCHEMA);
  addColumns(db, "acts", {
    target: "TEXT",
    spot: "TEXT",
    people: "TEXT",
    moved: "TEXT",
    told: "TEXT",
    arms: "TEXT",
  });
  addColumns(db, "act_groups", { backing: "TEXT" });
  addColumns(db, "act_incidents", { step_id: "INTEGER" });
  createLinkTables(db);
  createApartTable(db);
}

const named = (row: object) =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [`$${k}`, v]));

/**
 * Rebuilds the acts from the incidents: stories about one crime become one row
 * with its steps, places become ubigeos and spellings become one group. An act
 * takes the id of its first incident and a group keeps its row, so links stay
 * valid.
 */
export function buildActs(db: Database, places: Places): number {
  createActTables(db);
  const rows = db
    .query<Row, []>(
      `SELECT i.*, coalesce(a.published, substr(a.fetched_at, 1, 10)) published
       FROM incidents i JOIN articles a ON a.id = i.article_id ORDER BY i.id`,
    )
    .all()
    .filter((r) => !undatedMemory(r))
    // No story tells a crime from after it came out: the reader got it wrong.
    .map((r) =>
      r.date && day(r.date) > day(r.published) + 1 ? { ...r, date: null } : r,
    );
  const incidents = rows.map((r) => ({
    ...r,
    ubigeo: places.find(r),
    day: day(r.date ?? r.published),
    words: words(r.summary),
  }));
  const { links, happened: compared } = readCompared(db);
  const happened = new Map([...compared, ...rows.flatMap(crimeTime)]);
  const apart = readApart(db);
  const crimes = joinSteps(cluster(incidents, apart), links, apart, happened);
  db.transaction(() => {
    db.exec(
      "DELETE FROM acts; DELETE FROM act_steps; DELETE FROM act_incidents; DELETE FROM act_groups;",
    );
    const addAct = db.query(
      `INSERT INTO acts (id, crime, outcome, date, dated, ubigeo, summary, method, weapon, arms, target, spot, people, stories, moved, told)
       VALUES ($id, $crime, $outcome, $date, $dated, $ubigeo, $summary, $method, $weapon, $arms, $target, $spot, $people, $stories, $moved, $told)`,
    );
    const addStep = db.query(
      `INSERT INTO act_steps (id, act_id, outcome, date, dated, summary, stories)
       VALUES ($id, $act_id, $outcome, $date, $dated, $summary, $stories)`,
    );
    const link = db.query(
      "INSERT INTO act_incidents (incident_id, act_id, step_id) VALUES (?, ?, ?)",
    );
    for (const told of crimes) {
      const { act, steps } = describeCrime(told, happened);
      addAct.run(named(act));
      for (const { told: telling, ...step } of steps) {
        addStep.run(named({ ...step, act_id: act.id }));
        for (const i of telling) link.run(i.id, act.id, step.id);
      }
    }
    linkGroups(db);
    const name = db.query("INSERT OR REPLACE INTO places VALUES (?, ?)");
    for (const p of places.spelled(incidents)) name.run(...p);
  })();
  return crimes.length;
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
    .query<
      {
        act: number;
        name: string;
        role: string;
        article: number;
        outlet: string;
      },
      []
    >(
      `SELECT act_id act, name, role, article_id article, outlet FROM incident_groups
       JOIN act_incidents USING (incident_id) JOIN incidents ON incidents.id = incident_id
       JOIN articles ON articles.id = article_id`,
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
  const links: Link[] = [];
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
    for (const { act, role, outlet } of uses)
      links.push({ act, group: id, role, outlet });
  }
  const link = db.query(
    "INSERT INTO act_groups (act_id, group_id, role, backing) VALUES (?, ?, ?, ?)",
  );
  const pairs = Map.groupBy(links, (l) => `${l.act} ${l.group}`);
  for (const said of pairs.values())
    link.run(said[0]!.act, said[0]!.group, ...settleRole(said));
}

type Link = { act: number; group: number; role: string; outlet: string };

const accuses = (role: string) => role === "autor" || role === "presunto_autor";

/** The strongest role the stories give a group in an act, and who gives it. */
function settleRole(said: Link[]): [role: string, backing: Backing] {
  const role = ROLE_RANK.find((r) => said.some((l) => l.role === r))!;
  const outlets = new Set(
    said
      .filter((l) => l.role === role || (accuses(role) && accuses(l.role)))
      .map((l) => l.outlet),
  );
  if ([...outlets].some((o) => OFFICIAL.has(o))) return [role, "oficial"];
  return [role, outlets.size > 1 ? "varios" : "uno"];
}
