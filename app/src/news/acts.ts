import type { Database } from "bun:sqlite";

import { createGroupTables, linkGroups, nameGroups } from "./act-groups.ts";
import { createAttackTables } from "./attacks.ts";
import { createCaseTables, takeIn } from "./cases.ts";
import { addColumns } from "./columns.ts";
import { createCompanyTables } from "./companies.ts";
import { crimeTime, describeCrime, type Telling } from "./crime.ts";
import type { Named, Places } from "./places.ts";
import { joinSameWords } from "./same-words.ts";
import { createSceneTables } from "./scenes.ts";
import { createSpotTables } from "./spots.ts";

// What the pages read of an act. cases.ts says which stories tell it.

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
`;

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
  createSceneTables(db);
  createAttackTables(db);
  createCompanyTables(db);
  createSpotTables(db);
  addColumns(db, "scenes", { model: "TEXT" });
  addColumns(db, "attacks", { model: "TEXT" });
  createGroupTables(db);
  addColumns(db, "act_groups", { backing: "TEXT" });
  createCaseTables(db);
}

const named = (row: object) =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [`$${k}`, v]));

const day = (iso: string) => Date.parse(iso.slice(0, 10)) / 86_400_000;

/** The story with the day of its attack, wherever the reader put it. */
function dateAttack(i: Telling): Telling {
  // No story tells a crime from after it came out: the reader got it wrong.
  if (i.date && day(i.date) <= day(i.published) + 1) return i;
  const happened = i.outcome === "ataque" ? crimeTime(i) : null;
  return { ...i, date: happened?.length === 10 ? happened : null };
}

/** Describes again the acts whose stories changed. Returns how many. */
export function describeActs(db: Database): number {
  const members = db.query<Telling, [number]>(
    `SELECT i.*, m.ubigeo, coalesce(a.published, substr(a.fetched_at, 1, 10)) published
     FROM act_members m JOIN incidents i ON i.id = m.incident_id
     JOIN articles a ON a.id = i.article_id WHERE m.act_id = ? ORDER BY i.id`,
  );
  const clear = ["acts WHERE id", "act_steps WHERE act_id"].map((of) =>
    db.query(`DELETE FROM ${of} = ?`),
  );
  const done = db.query("UPDATE act_ids SET changed = 0 WHERE id = ?");
  const addAct = db.query(
    `INSERT INTO acts (id, crime, outcome, date, dated, ubigeo, summary, method, weapon, arms, target, spot, people, stories, moved, told)
     VALUES ($id, $crime, $outcome, $date, $dated, $ubigeo, $summary, $method, $weapon, $arms, $target, $spot, $people, $stories, $moved, $told)`,
  );
  // A step an analyst took out of an act that waits is still in that act.
  const addStep = db.query(
    `INSERT OR REPLACE INTO act_steps (id, act_id, outcome, date, dated, summary, stories)
     VALUES ($id, $act_id, $outcome, $date, $dated, $summary, $stories)`,
  );
  const setStep = db.query(
    "UPDATE act_members SET step_id = ? WHERE incident_id = ?",
  );
  return db
    .transaction(() => {
      // A story just read again is not back in its act until the next takeIn,
      // so the act waits. One joined to another meanwhile goes: its steps are
      // the other's now.
      const ids = db
        .query<{ id: number }, []>(
          `SELECT id FROM act_ids WHERE changed AND (into_id IS NOT NULL
           OR id NOT IN (SELECT act_id FROM act_left WHERE act_id IS NOT NULL))`,
        )
        .all()
        .map((r) => r.id);
      // All go first: the first story of a step may have changed acts.
      for (const id of ids) for (const c of clear) c.run(id);
      for (const id of ids) {
        done.run(id);
        const told = members.all(id).map(dateAttack);
        if (!told.length) continue;
        const { act, steps } = describeCrime(told);
        addAct.run(named({ id, ...act }));
        for (const { told: telling, fresh: _, ...step } of steps) {
          addStep.run(named({ ...step, act_id: id }));
          for (const i of telling) setStep.run(step.id, i.id);
        }
      }
      if (ids.length) linkGroups(db, ids);
      return ids.length;
    })
    .immediate();
}

/** Describes every act again, after a change to the rules. */
export function describeAgain(db: Database) {
  db.transaction(() => {
    db.exec(
      "DELETE FROM acts; DELETE FROM act_steps; DELETE FROM act_groups; UPDATE act_ids SET changed = 1 WHERE into_id IS NULL;",
    );
    nameGroups(db);
    describeActs(db);
  }).immediate();
}

/** The names of the places, as the press spells them. */
function namePlaces(db: Database, places: Places) {
  const told = db
    .query<Named & { ubigeo: string | null }, []>(
      `SELECT m.ubigeo, department, province, district
       FROM act_members m JOIN incidents ON incidents.id = incident_id`,
    )
    .all();
  const name = db.query("INSERT OR REPLACE INTO places VALUES (?, ?)");
  db.transaction(() => {
    for (const p of places.spelled(told)) name.run(...p);
  }).immediate();
}

/**
 * Brings the acts up to date with what the reader found: each new incident
 * goes to its act or opens one. Returns how many incidents were new.
 */
export function buildActs(db: Database, places: Places): number {
  const arrived = takeIn(db, places);
  if (arrived.length) {
    joinSameWords(db, arrived);
    db.transaction(() => nameGroups(db)).immediate();
    namePlaces(db, places);
  }
  describeActs(db);
  // A name can become a group, or stop being one, in acts that did not change.
  if (arrived.length) linkGroups(db);
  return arrived.length;
}
