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

export function actFilter(q: ActQuery): Filter {
  const conds: string[] = ["1"];
  const args: SQLQueryBindings[] = [];
  const add = (cond: string, ...values: SQLQueryBindings[]) => {
    conds.push(cond);
    args.push(...values);
  };
  if (q.crime) add("acts.crime = ?", q.crime);
  if (q.target) add("acts.target = ?", q.target);
  if (q.place && /^\d+$/.test(q.place))
    add("acts.ubigeo GLOB ?", `${q.place}*`);
  if (q.from) add("acts.date >= ?", q.from);
  if (q.to) add("acts.date <= ?", q.to);
  if (q.group === "any") {
    add(
      `EXISTS (SELECT 1 FROM act_groups g JOIN groups ON groups.id = g.group_id
       WHERE g.act_id = acts.id AND NOT hidden)`,
    );
  } else if (q.group) {
    add(
      "EXISTS (SELECT 1 FROM act_groups g WHERE g.act_id = acts.id AND g.group_id = ?)",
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
