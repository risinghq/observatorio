import type { Database, SQLQueryBindings } from "bun:sqlite";

import {
  ACCUSED,
  actFilter,
  RELATION,
  THE_GROUP,
  type ActQuery,
} from "./acts-query.ts";

/**
 * What the press makes of two groups in one act. "junto" is that it names both
 * for the act, which does not prove that they work together.
 */
export type RelationKind = "junto" | "rival" | "mencion";
export type Relation = {
  kind: RelationKind;
  id: number;
  name: string;
  acts: number;
};

/** The groups in the acts of the chosen one, by what joins them. */
export function groupRelations(db: Database, q: ActQuery): Relation[] {
  if (!Number(q.group)) return [];
  const { where, args } = actFilter({ ...q, with: "" });
  return db
    .query<Relation, SQLQueryBindings[]>(
      `SELECT ${RELATION} kind, groups.id, name, count(*) acts
       FROM act_groups mine JOIN act_groups other
       ON other.act_id = mine.act_id AND other.group_id <> mine.group_id
       JOIN groups ON groups.id = other.group_id JOIN acts ON acts.id = mine.act_id
       WHERE mine.group_id = ${THE_GROUP} AND NOT hidden AND ${where}
       GROUP BY 1, 2 ORDER BY 4 DESC, 3, 1`,
    )
    .all(Number(q.group), ...args);
}

/** Who says the chosen group did its acts, a `Backing` and its acts. */
export function backingCounts(db: Database, q: ActQuery): [string, number][] {
  if (!Number(q.group)) return [];
  const { where, args } = actFilter({ ...q, backing: "" });
  return db
    .query<{ backing: string; acts: number }, SQLQueryBindings[]>(
      `SELECT backing, count(*) acts FROM act_groups JOIN acts ON acts.id = act_id
       WHERE group_id = ${THE_GROUP} AND ${ACCUSED} AND backing IS NOT NULL AND ${where}
       GROUP BY 1 ORDER BY 2 DESC, 1`,
    )
    .all(Number(q.group), ...args)
    .map((r) => [r.backing, r.acts]);
}
