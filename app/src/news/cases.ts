import type { Database } from "bun:sqlite";

import type { Named, Places } from "./places.ts";
import { reasonFor } from "./reasons.ts";

// Which stories tell one act. An act keeps its number for good: `act_ids` holds
// every number ever given, and one joined to another leads there. Any change to
// the members marks the act, and acts.ts describes it again.

const SCHEMA = `
CREATE TABLE IF NOT EXISTS act_ids (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  into_id INTEGER,
  changed INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS act_ids_changed ON act_ids (id) WHERE changed;
CREATE INDEX IF NOT EXISTS act_ids_into ON act_ids (into_id);
CREATE TABLE IF NOT EXISTS act_members (
  incident_id INTEGER PRIMARY KEY,
  act_id INTEGER,
  step_id INTEGER,
  ubigeo TEXT,
  how TEXT NOT NULL DEFAULT 'nuevo',
  why TEXT,
  sure INTEGER NOT NULL DEFAULT 1,
  asked INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS act_members_act ON act_members (act_id);
CREATE TABLE IF NOT EXISTS act_left (
  article_id INTEGER NOT NULL,
  crime TEXT NOT NULL,
  act_id INTEGER,
  how TEXT NOT NULL,
  why TEXT,
  sure INTEGER NOT NULL,
  asked INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS act_apart (
  act_id INTEGER NOT NULL,
  other_id INTEGER NOT NULL,
  PRIMARY KEY (act_id, other_id)
) WITHOUT ROWID;
CREATE TRIGGER IF NOT EXISTS act_members_added AFTER INSERT ON act_members BEGIN
  UPDATE act_ids SET changed = 1 WHERE id = new.act_id;
END;
CREATE TRIGGER IF NOT EXISTS act_members_moved AFTER UPDATE OF act_id ON act_members BEGIN
  UPDATE act_ids SET changed = 1 WHERE id IN (old.act_id, new.act_id);
END;
CREATE TRIGGER IF NOT EXISTS act_members_gone AFTER DELETE ON act_members BEGIN
  UPDATE act_ids SET changed = 1 WHERE id = old.act_id;
END;
CREATE TRIGGER IF NOT EXISTS incidents_leave_act AFTER DELETE ON incidents BEGIN
  INSERT INTO act_left SELECT old.article_id, old.crime, act_id, how, why, sure, asked
    FROM act_members WHERE incident_id = old.id;
  DELETE FROM act_members WHERE incident_id = old.id;
END;
`;

/**
 * How a story came to its act: it opened it, its words match another story's,
 * the model matched it, or an analyst put it there.
 */
export type How = "nuevo" | "palabras" | "modelo" | "analista";
/** What a story's row says of the join. */
export type Reason = { how: How; why: string | null; sure: boolean };

export function createCaseTables(db: Database) {
  db.exec(SCHEMA);
}

/** The act a number leads to, after any joins. */
export const currentAct = (db: Database, id: number): number =>
  db
    .query<{ id: number }, [number]>(
      "SELECT coalesce(into_id, id) id FROM act_ids WHERE id = ?",
    )
    .get(id)?.id ?? id;

const openAct = (db: Database): number =>
  Number(db.query("INSERT INTO act_ids DEFAULT VALUES").run().lastInsertRowid);

type Arrival = Named & {
  id: number;
  article_id: number;
  crime: string;
  memory: number;
  passing: number;
};

/**
 * An attack that a story of three or more crimes names with no day, spot,
 * method, weapon or group. With no district either, nobody can tell it from a
 * case the file already has.
 */
const IN_PASSING = `(outcome = 'ataque' AND date IS NULL
  AND length(coalesce(happened, '')) < 10
  AND coalesce(spot, method, weapon) IS NULL
  AND NOT EXISTS (SELECT 1 FROM incident_groups WHERE incident_id = i.id)
  AND (SELECT count(*) FROM incidents o WHERE o.article_id = i.article_id) >= 3)`;

type Left = {
  act_id: number | null;
  crime: string;
  how: string;
  why: string | null;
  sure: number;
  asked: number;
};

/**
 * Gives every new incident a place in the file, and returns them. One from a
 * story read again goes back to the act the story was in. Any other opens an
 * act, except one that only recalls a crime and not when, or that a round-up
 * names in passing.
 */
export function takeIn(db: Database, places: Places): number[] {
  const arrivals = db
    .query<Arrival, []>(
      `SELECT id, article_id, crime, department, province, district,
         news IS 'recuerdo' AND happened IS NULL AND date IS NULL memory,
         ${IN_PASSING} passing
       FROM incidents i WHERE NOT EXISTS (SELECT 1 FROM act_members WHERE incident_id = i.id)
       ORDER BY id`,
    )
    .all();
  const leftBy = db.query<Left, [number]>(
    "SELECT act_id, crime, how, why, sure, asked FROM act_left WHERE article_id = ?",
  );
  const add = db.query(
    "INSERT INTO act_members (incident_id, act_id, ubigeo, how, why, sure, asked) VALUES (?, ?, ?, ?, ?, ?, ?)",
  );
  db.transaction(() => {
    for (const [article, told] of Map.groupBy(arrivals, (a) => a.article_id)) {
      const left = leftBy.all(article);
      const only = left.length === 1 && told.length === 1;
      for (const i of told) {
        const at = only ? 0 : left.findIndex((l) => l.crime === i.crime);
        const was = at < 0 ? undefined : left.splice(at, 1)[0];
        const place = places.find(i);
        const inDistrict = place?.length === 6;
        const act = was?.act_id
          ? currentAct(db, was.act_id)
          : i.memory || (i.passing && !inDistrict)
            ? null
            : openAct(db);
        const { how, why, sure, asked } = was?.act_id ? was : NEW;
        add.run(i.id, act, place, how, why, sure, asked);
      }
    }
    db.exec("DELETE FROM act_left");
  }).immediate();
  return arrivals.map((a) => a.id);
}
const NEW = { how: "nuevo", why: null, sure: 1, asked: 0 };

const areApart = (db: Database, a: number, b: number) =>
  !!db
    .query("SELECT 1 FROM act_apart WHERE act_id = ? AND other_id = ?")
    .get(Math.min(a, b), Math.max(a, b));

const setApart = (db: Database, a: number, b: number) =>
  db
    .query("INSERT OR IGNORE INTO act_apart VALUES (?, ?)")
    .run(Math.min(a, b), Math.max(a, b));

/** The acts an analyst said are not this one. */
export const actsApart = (db: Database, act: number): number[] =>
  db
    .query<{ id: number }, [number]>(
      `SELECT other_id id FROM act_apart WHERE act_id = ?1
       UNION SELECT act_id FROM act_apart WHERE other_id = ?1`,
    )
    .all(act)
    .map((r) => r.id);

/** Makes two acts one. The older number stays, and the other leads to it. */
function merge(db: Database, a: number, b: number): number {
  const [kept, gone] = [Math.min(a, b), Math.max(a, b)];
  const others = actsApart(db, gone);
  db.query("DELETE FROM act_apart WHERE ?1 IN (act_id, other_id)").run(gone);
  for (const other of others) if (other !== kept) setApart(db, kept, other);
  db.query("UPDATE act_members SET act_id = ? WHERE act_id = ?").run(
    kept,
    gone,
  );
  db.query("UPDATE act_ids SET into_id = ?1 WHERE ?2 IN (id, into_id)").run(
    kept,
    gone,
  );
  return kept;
}

/** Whether one story tells both acts, so they are two. */
const toldApart = (db: Database, a: number, b: number) =>
  !!db
    .query(
      `SELECT 1 FROM act_members m JOIN incidents i ON i.id = m.incident_id
       JOIN incidents j ON j.article_id = i.article_id
       JOIN act_members o ON o.incident_id = j.id
       WHERE m.act_id = ? AND o.act_id = ?`,
    )
    .get(a, b);

/**
 * Puts an incident, and the act it is in, together with another act. False when
 * an analyst or a story that tells both has them apart, or when either is gone.
 */
export function join(
  db: Database,
  incident: number,
  other: number,
  { how, why, sure }: Reason,
): boolean {
  return db
    .transaction(() => {
      const mine = db
        .query<{ act_id: number | null }, [number]>(
          "SELECT act_id FROM act_members WHERE incident_id = ?",
        )
        .get(incident);
      const act = currentAct(db, other);
      const held = db.query("SELECT 1 FROM act_members WHERE act_id = ?");
      if (!mine || mine.act_id === act || !held.get(act)) return false;
      if (
        mine.act_id &&
        (areApart(db, mine.act_id, act) || toldApart(db, mine.act_id, act))
      )
        return false;
      const kept = mine.act_id ? merge(db, mine.act_id, act) : act;
      db.query(
        "UPDATE act_members SET act_id = ?, how = ?, why = ?, sure = ? WHERE incident_id = ?",
      ).run(kept, how, why && reasonFor(db, why, [kept]), +sure, incident);
      return true;
    })
    .immediate();
}

/**
 * Makes one act of two that a story tells apart, when the model is sure the
 * story split one crime. An analyst's word still keeps them apart.
 */
export function joinSplit(
  db: Database,
  a: number,
  b: number,
  why: string,
): boolean {
  return db
    .transaction(() => {
      const held = db.query("SELECT 1 FROM act_members WHERE act_id = ?");
      if (a === b || !held.get(a) || !held.get(b) || areApart(db, a, b))
        return false;
      db.query(
        `UPDATE act_members SET how = 'modelo', why = ?, sure = 1
         WHERE incident_id = (SELECT min(incident_id) FROM act_members
           WHERE act_id = ? AND how = 'nuevo')`,
      ).run(reasonFor(db, why, [a, b]), Math.max(a, b));
      merge(db, a, b);
      return true;
    })
    .immediate();
}

/**
 * Takes incidents out of an act into one of their own, on an analyst's word.
 * Returns its number, or null when they are not all in the act or none would
 * stay.
 */
export function takeOut(
  db: Database,
  act: number,
  incidents: number[],
): number | null {
  return db
    .transaction(() => {
      const members = db
        .query<{ id: number }, [number]>(
          "SELECT incident_id id FROM act_members WHERE act_id = ?",
        )
        .all(act)
        .map((m) => m.id);
      const out = new Set(incidents);
      const staying = members.filter((id) => !out.has(id)).length;
      if (!staying || staying + out.size !== members.length) return null;
      const opened = openAct(db);
      const move = db.query(
        "UPDATE act_members SET act_id = ?, how = 'analista', why = NULL, sure = 1, asked = 1 WHERE incident_id = ?",
      );
      for (const id of out) move.run(opened, id);
      setApart(db, act, opened);
      return opened;
    })
    .immediate();
}

/** Makes two acts one on an analyst's word, whoever had them apart. */
export function putTogether(db: Database, act: number, other: number): number {
  return db
    .transaction(() => {
      db.query(
        "UPDATE act_members SET how = 'analista', why = NULL, sure = 1 WHERE act_id = ?",
      ).run(Math.max(act, other));
      return merge(db, act, other);
    })
    .immediate();
}
