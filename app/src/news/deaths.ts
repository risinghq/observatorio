import type { Database } from "bun:sqlite";

/** The dead of one province, or of a department when no story says more. */
export type Deaths = [place: string, dead: number];

/** From here on, two acts of a province with as many dead are one massacre. */
const MASSACRE = 5;
/** A larger toll was always a sum of many crimes, or a mistake of the reader. */
const LARGEST = 15;

/**
 * The people the news says were murdered in a year, by place. Only an exact
 * day counts, because a crime told without one is often an older crime told
 * again. The news returns to a massacre for months with other dates.
 */
export function deathsByPlace(db: Database, year: number): Deaths[] {
  return db
    .query<{ place: string; dead: number }, [number, number, string]>(
      `WITH tolls AS (
         SELECT id, substr(ifnull(ubigeo, ''), 1, 4) place, json_extract(people, '$.muertos') dead
         FROM acts
         WHERE crime IN ('homicidio', 'sicariato') AND dated = 1
           AND json_extract(people, '$.muertos') BETWEEN 1 AND ?1
           AND substr(date, 1, 4) = ?3
       ), told_once AS (
         SELECT place, dead FROM tolls
         GROUP BY place, dead, CASE WHEN dead >= ?2 THEN 0 ELSE id END
       )
       SELECT place, sum(dead) dead FROM told_once GROUP BY place ORDER BY place`,
    )
    .all(LARGEST, MASSACRE, String(year))
    .map(({ place, dead }) => [place, dead]);
}
