import type { Database, SQLQueryBindings } from "bun:sqlite";

import type { People } from "./incidents.ts";

export type Act = {
  id: number;
  crime: string;
  outcome: string;
  date: string;
  dated: number;
  ubigeo: string | null;
  summary: string;
  method: string | null;
  weapon: string | null;
  target: string | null;
  spot: string | null;
  people: People;
  stories: number;
  moved: string | null;
};
/** SQLite keeps the counts as JSON. */
export type ActRow = Omit<Act, "people"> & { people: string | null };
export type GroupRef = { id: number; name: string; role: string };

/** Every word must appear, and the last one may be half typed. */
export function matchQuery(q: string): string | null {
  const words = q.match(/[\p{L}\p{N}]+/gu);
  if (!words) return null;
  return words
    .map((w, i) => (i === words.length - 1 ? `"${w}"*` : `"${w}"`))
    .join(" ");
}

export type ActQuery = Record<string, string | undefined>;
type Filter = { where: string; args: SQLQueryBindings[] };

/** Peru keeps UTC-5 all year. */
const LIMA = 5 * 3_600_000;

/** The day in Peru, some days ago. */
export const dayAgo = (days: number): string =>
  new Date(Date.now() - LIMA - days * 86_400_000).toISOString().slice(0, 10);

/** The first day asked for. `days` counts back from today, so a saved link moves on. */
export const firstDay = ({ days, from }: ActQuery): string | undefined =>
  days && /^\d{1,4}$/.test(days) ? dayAgo(Number(days)) : from;

/**
 * The date a period speaks of: the crime's, or with `moved` the last arrest,
 * seizure or sentence of an older one.
 */
export const periodColumn = (q: ActQuery) =>
  q.moved ? "acts.moved" : "acts.date";

/** How far the press says a case got. `outcome` holds the furthest step. */
export const STATE =
  "CASE WHEN acts.outcome IN ('captura', 'condena') THEN acts.outcome ELSE 'abierto' END";

export function actFilter(q: ActQuery): Filter {
  const conds: string[] = ["1"];
  const args: SQLQueryBindings[] = [];
  const add = (cond: string, ...values: SQLQueryBindings[]) => {
    conds.push(cond);
    args.push(...values);
  };
  if (q.crime) add("acts.crime = ?", q.crime);
  if (q.target) add("acts.target = ?", q.target);
  if (q.state) add(`${STATE} = ?`, q.state);
  if (q.place && /^\d+$/.test(q.place))
    add("acts.ubigeo GLOB ?", `${q.place}*`);
  const from = firstDay(q);
  const when = periodColumn(q);
  if (from) add(`${when} >= ?`, from);
  if (q.to) add(`${when} <= ?`, q.to);
  // The crimes of the period itself are in the plain list.
  if (q.moved) add("acts.moved IS NOT NULL");
  if (q.moved && from) add("acts.date < ?", from);
  if (q.group === "any") {
    add(
      `EXISTS (SELECT 1 FROM act_groups g JOIN groups ON groups.id = g.group_id
       WHERE g.act_id = acts.id AND NOT hidden)`,
    );
  } else if (q.group) {
    // A link to a group that was joined to another shows the other.
    add(
      `acts.id IN (SELECT act_id FROM act_groups WHERE group_id =
       coalesce((SELECT joined_to FROM groups WHERE id = ?), ?))`,
      Number(q.group),
      Number(q.group),
    );
  }
  const match = q.q && matchQuery(q.q);
  if (match) {
    add(
      `acts.id IN (SELECT act_id FROM act_incidents JOIN incidents i ON i.id = incident_id
       WHERE i.article_id IN (SELECT rowid FROM articles_fts WHERE articles_fts MATCH ?))`,
      match,
    );
  }
  return { where: conds.join(" AND "), args };
}

/** The acts with their counts read and the groups that show. */
export function withGroups<T extends ActRow>(db: Database, acts: T[]) {
  const groups = Map.groupBy(
    db
      .query<GroupRef & { act: number }, [string]>(
        `SELECT act_id act, groups.id, name, role FROM act_groups JOIN groups ON groups.id = group_id
         WHERE NOT hidden AND act_id IN (SELECT value FROM json_each(?)) ORDER BY name`,
      )
      .all(JSON.stringify(acts.map((a) => a.id))),
    (g) => g.act,
  );
  return acts.map((a) => ({
    ...a,
    people: JSON.parse(a.people ?? "{}") as People,
    groups: (groups.get(a.id) ?? []).map(({ id, name, role }) => ({
      id,
      name,
      role,
    })),
  }));
}
