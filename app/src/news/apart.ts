import type { Database } from "bun:sqlite";

// An analyst's word on which stories tell one crime. It outlives the rebuilds:
// `apart` keeps two incidents out of the same act whatever links them.

const SCHEMA = `
CREATE TABLE IF NOT EXISTS apart (
  incident_id INTEGER NOT NULL,
  other_id INTEGER NOT NULL,
  PRIMARY KEY (incident_id, other_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS apart_other ON apart (other_id);
CREATE TRIGGER IF NOT EXISTS incidents_forget_apart AFTER DELETE ON incidents BEGIN
  DELETE FROM apart WHERE incident_id = old.id OR other_id = old.id;
END;
`;

export function createApartTable(db: Database) {
  db.exec(SCHEMA);
}

/** Pairs of incidents, the one taken out of the act first. */
export const readApart = (db: Database): [number, number][] =>
  db
    .query<{ incident_id: number; other_id: number }, []>("SELECT * FROM apart")
    .all()
    .map((p) => [p.incident_id, p.other_id]);

const incidentsOf = (db: Database, act: number): number[] =>
  db
    .query<{ id: number }, [number]>(
      "SELECT incident_id id FROM act_incidents WHERE act_id = ? ORDER BY 1",
    )
    .all(act)
    .map((r) => r.id);

/**
 * Takes incidents out of an act, from the next rebuild on. False when they are
 * not all in it, or when none would stay.
 */
export function takeOut(db: Database, act: number, incidents: number[]) {
  const members = incidentsOf(db, act);
  const out = new Set(incidents);
  const staying = members.filter((id) => !out.has(id));
  if (!staying.length || staying.length + out.size !== members.length)
    return false;
  const add = db.query("INSERT OR IGNORE INTO apart VALUES (?, ?)");
  db.transaction(() => {
    for (const id of out) for (const other of staying) add.run(id, other);
  })();
  return true;
}

/**
 * Makes two acts one from the next rebuild on, whoever had them apart. With an
 * act and itself, it lets back what was to leave.
 */
export function putTogether(db: Database, act: number, other: number) {
  const [mine, theirs] = [incidentsOf(db, act), incidentsOf(db, other)];
  if (!mine.length || !theirs.length) return false;
  db.transaction(() => {
    db.query(
      `DELETE FROM apart WHERE
       (incident_id IN (SELECT value FROM json_each(?1)) AND other_id IN (SELECT value FROM json_each(?2)))
       OR (incident_id IN (SELECT value FROM json_each(?2)) AND other_id IN (SELECT value FROM json_each(?1)))`,
    ).run(JSON.stringify(mine), JSON.stringify(theirs));
    if (act !== other)
      db.query(
        `INSERT INTO crime_links (incident_id, other_id, sure) VALUES (?, ?, 1)
         ON CONFLICT DO UPDATE SET sure = 1`,
      ).run(mine[0]!, theirs[0]!);
  })();
  return true;
}
