import type { Database, SQLQueryBindings } from "bun:sqlite";

import {
  actFilter,
  idList,
  withGroups,
  type ActQuery,
  type ActRow,
} from "./acts-query.ts";
import { OFFICIAL } from "./sources.ts";

const ACTS = 5;
const CHOSEN = 100;
const SOURCES_EACH = 2;
/** Deaths, then kidnappings, then attacks, whatever the press made of them. */
export const GRAVITY = `CASE
  WHEN crime IN ('homicidio', 'sicariato') OR json_extract(people, '$.muertos') > 0 THEN 0
  WHEN crime = 'secuestro' THEN 1
  WHEN outcome = 'ataque' AND crime IN ('ataque_armado', 'extorsion', 'terrorismo') THEN 2
  ELSE 3 END`;

export type BriefSource = { outlet: string; url: string; published: string };

/**
 * The acts a brief tells, the gravest first and then the most reported, with
 * the stories that back them. `sin` lists the acts its writer left out. With
 * `hechos` the writer chose the acts, so it tells them all.
 */
export function briefActs(db: Database, q: ActQuery) {
  const { where, args } = actFilter(q);
  const acts = db
    .query<ActRow, SQLQueryBindings[]>(
      `SELECT * FROM acts WHERE ${where} AND id NOT IN (SELECT value FROM json_each(?))
       ORDER BY ${GRAVITY}, stories DESC, date DESC, id LIMIT ?`,
    )
    .all(...args, JSON.stringify(idList(q.sin)), q.hechos ? CHOSEN : ACTS);
  return withGroups(db, acts).map((act) => ({
    ...act,
    sources: mainSources(db, act.id),
  }));
}

/** A state body's own story first, then the newest, each of another outlet. */
export function mainSources(db: Database, act: number): BriefSource[] {
  const stories = db
    .query<BriefSource, [number]>(
      `SELECT outlet, url, published FROM act_members
       JOIN incidents ON incidents.id = incident_id JOIN articles ON articles.id = article_id
       WHERE act_id = ? ORDER BY published DESC, articles.id`,
    )
    .all(act);
  const official = (s: BriefSource) => Number(OFFICIAL.has(s.outlet));
  const outlets = Map.groupBy(
    stories.sort((a, b) => official(b) - official(a)),
    (s) => s.outlet,
  );
  return [...outlets.values()].slice(0, SOURCES_EACH).map(([first]) => first!);
}
