import type { Database } from "bun:sqlite";

import { dayAgo, firstDay, type ActQuery } from "./acts-query.ts";

const DAY = 86_400_000;
type Range = { from: string; to: string };

const addDays = (day: string, n: number) =>
  new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);

/**
 * The days a query covers and as many just before them, if it has a start.
 * News keeps adding old crimes, so the days before count only the acts `told`
 * by a day that gives them as much later news as the query's own days have had.
 */
export function twoPeriods(
  q: ActQuery,
): { now: Range; before: Range; told: string } | null {
  const from = firstDay(q);
  if (!from) return null;
  // A month still running is compared up to today, not to its last day.
  const today = dayAgo(0);
  const to = q.to && q.to < today ? q.to : today;
  const length = Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1;
  if (!(length > 0)) return null;
  return {
    now: { from, to },
    before: { from: addDays(from, -length), to: addDays(from, -1) },
    told: addDays(today, -length),
  };
}

/** The stories of some days that the reader has seen, crime or not. */
export const storiesRead = (db: Database, { from, to }: Range): number =>
  db
    .query<{ n: number }, [string, string]>(
      `SELECT count(*) n FROM articles a JOIN readings r ON r.article_id = a.id
       WHERE r.status <> 'waiting' AND a.published >= ? AND a.published < ?`,
    )
    .get(from, addDays(to, 1))!.n;

/**
 * How many of every 100 acts of some days were compared with the rest. The
 * others may repeat one another, which makes a period look worse than it was.
 */
export const actsCompared = (db: Database, { from, to }: Range): number =>
  db
    .query<{ n: number | null }, [string, string]>(
      `SELECT round(100 * avg(EXISTS (SELECT 1 FROM act_incidents JOIN compared USING (incident_id)
         WHERE act_id = acts.id))) n FROM acts WHERE date BETWEEN ? AND ?`,
    )
    .get(from, to)!.n ?? 100;

type GroupCount = { id: number; name: string; acts: number; mentions: number };

/** Each group of either period with the acts that name it in both. */
export function groupChanges(now: GroupCount[], before: GroupCount[]) {
  const count = (groups: GroupCount[], id: number) => {
    const group = groups.find((g) => g.id === id);
    return group ? group.acts + group.mentions : 0;
  };
  const names = new Map([...before, ...now].map((g) => [g.id, g.name]));
  return [...names].map(([id, name]) => ({
    id,
    name,
    now: count(now, id),
    before: count(before, id),
  }));
}
