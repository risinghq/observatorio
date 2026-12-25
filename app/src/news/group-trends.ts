import type { Database, SQLQueryBindings } from "bun:sqlite";

import {
  ACCUSED,
  actFilter,
  type ActQuery,
  type Backing,
} from "./acts-query.ts";
import { twoPeriods, type Range } from "./change.ts";

const DAYS = "90";
/** One act may be a name the reader or the outlet got wrong. */
const ENOUGH = 2;
const SHOWN = 20;
/** An outlet read much more in one period would make groups seem to grow. */
const STEADY = 0.5;

type Counts = { now: number; before: number };
type Named = { id: number; name: string };
type Use = Named & {
  act: number;
  date: string;
  crime: string;
  ubigeo: string | null;
  backing: Backing;
};
type Trend = Named & {
  /** Its most frequent crime and province in the period. */
  crime: string;
  place: string | null;
  last: string;
  /** Whether a state body accuses it of some act. */
  official: boolean;
};
export type NewGroup = Trend & {
  acts: number;
  /** The older groups whose name it carries. */
  from: Named[];
};
export type ActiveGroup = Trend &
  Counts & {
    /** The same with the groups that carry its name, when there are any. */
    family: Counts | null;
  };
export type GroupTrends = {
  now: Range;
  before: Range;
  /** Named in the period and never before it. */
  fresh: NewGroup[];
  active: ActiveGroup[];
  /** The outlets left out: read much more in one period than in the other. */
  uneven: string[];
};

/**
 * The groups the press names for the first time in a period, and those it
 * accuses most, beside the days before. Both periods count only the acts told
 * by outlets read about equally in both, so that a new outlet makes no trend.
 */
export function groupTrends(db: Database, asked: ActQuery): GroupTrends | null {
  const q: ActQuery = { days: DAYS, place: asked.place, crime: asked.crime };
  if (asked.days) q.days = asked.days;
  const periods = twoPeriods(q);
  if (!periods) return null;

  const outlets = readIn(db, periods);
  const steady = outlets.filter(isSteady).map((o) => o.outlet);
  const uses = (range: Range, told?: string) =>
    accused(db, { ...q, days: "", ...range, told }, steady);
  const now = uses(periods.now);
  const before = uses(periods.before, periods.told);

  const seen = seenBefore(db, periods.now.from);
  const ties = familyTies(db);
  const groups = [...Map.groupBy(now, (u) => u.id).values()].sort(
    (a, b) => b.length - a.length || a[0]!.name.localeCompare(b[0]!.name, "es"),
  );
  return {
    now: periods.now,
    before: periods.before,
    fresh: groups
      .filter((g) => g.length >= ENOUGH && !seen.has(g[0]!.id))
      .map((g) => ({
        ...trend(g),
        acts: g.length,
        from: ties
          .filter((t) => t.member_id === g[0]!.id && seen.has(t.head_id))
          .map((t) => ({ id: t.head_id, name: t.head })),
      })),
    active: groups
      .filter((g) => g.length >= ENOUGH && seen.has(g[0]!.id))
      .slice(0, SHOWN)
      .map((g) => ({
        ...trend(g),
        now: g.length,
        before: before.filter((u) => u.id === g[0]!.id).length,
        family: familyCounts(ties, g[0]!.id, now, before),
      })),
    uneven: outlets.filter((o) => !isSteady(o)).map((o) => o.outlet),
  };
}

type Read = Counts & { outlet: string };

const isSteady = ({ now, before }: Read): boolean =>
  Math.min(now, before) >= STEADY * Math.max(now, before);

/** The stories of each outlet the reader has seen in either period. */
const readIn = (
  db: Database,
  { now, before }: { now: Range; before: Range },
): Read[] =>
  db
    .query<Read, [string, string, string]>(
      `SELECT outlet, sum(published >= ?1) now, sum(published < ?1) before
       FROM articles a JOIN readings r ON r.article_id = a.id
       WHERE r.status <> 'waiting' AND published >= ?2 AND published < date(?3, '+1 day')
       GROUP BY outlet ORDER BY outlet`,
    )
    .all(now.from, before.from, now.to);

/** Each act of the query with each group accused of it, told by these outlets. */
function accused(db: Database, q: ActQuery, outlets: string[]): Use[] {
  const { where, args } = actFilter({ ...q, todo: "1" });
  return db
    .query<Use, SQLQueryBindings[]>(
      `SELECT groups.id, name, acts.id act, date, crime, ubigeo, backing
       FROM acts JOIN act_groups g ON g.act_id = acts.id JOIN groups ON groups.id = g.group_id
       WHERE NOT hidden AND ${ACCUSED} AND ${where}
       AND EXISTS (SELECT 1 FROM act_members m JOIN incidents i ON i.id = m.incident_id
         JOIN articles s ON s.id = i.article_id
         WHERE m.act_id = acts.id AND s.outlet IN (SELECT value FROM json_each(?)))`,
    )
    .all(...args, JSON.stringify(outlets));
}

/** The groups with any part in an act from before a day, in the whole country. */
const seenBefore = (db: Database, day: string): Set<number> =>
  new Set(
    db
      .query<{ id: number }, [string]>(
        `SELECT DISTINCT group_id id FROM act_groups JOIN acts ON acts.id = act_id
         WHERE date < ?1 OR told < ?1`,
      )
      .all(day)
      .map((g) => g.id),
  );

function trend(uses: Use[]): Trend {
  const provinces = uses.flatMap((u) => u.ubigeo?.slice(0, 4) ?? []);
  return {
    id: uses[0]!.id,
    name: uses[0]!.name,
    crime: commonest(uses.map((u) => u.crime))!,
    place: commonest(provinces) ?? null,
    last: uses.reduce((last, u) => (u.date > last ? u.date : last), ""),
    official: uses.some((u) => u.backing === "oficial"),
  };
}

const commonest = (values: string[]): string | undefined =>
  [...Map.groupBy(values, (v) => v)].sort(
    (a, b) => b[1].length - a[1].length,
  )[0]?.[0];

type Tie = { head_id: number; head: string; member_id: number };

const familyTies = (db: Database): Tie[] =>
  db
    .query<Tie, []>(
      `SELECT head_id, head.name head, member_id FROM group_families
       JOIN groups head ON head.id = head_id JOIN groups member ON member.id = member_id
       WHERE NOT head.hidden AND NOT member.hidden`,
    )
    .all();

function familyCounts(
  ties: Tie[],
  id: number,
  now: Use[],
  before: Use[],
): Counts | null {
  const members = ties.filter((t) => t.head_id === id);
  if (!members.length) return null;
  const ids = new Set([id, ...members.map((t) => t.member_id)]);
  const acts = (uses: Use[]) =>
    new Set(uses.filter((u) => ids.has(u.id)).map((u) => u.act)).size;
  return { now: acts(now), before: acts(before) };
}

/** The groups whose name holds this one's, those with most acts first. */
export const membersOf = (db: Database, id: number) =>
  db
    .query<Named & { acts: number }, [number]>(
      `SELECT groups.id, name, count(*) acts FROM group_families
       JOIN groups ON groups.id = member_id JOIN act_groups ON group_id = member_id
       WHERE head_id = ? AND NOT hidden GROUP BY groups.id ORDER BY acts DESC, name`,
    )
    .all(id);

/** The groups whose name this one holds, those with most acts first. */
export const headsOf = (db: Database, id: number) =>
  db
    .query<Named & { acts: number }, [number]>(
      `SELECT groups.id, name, count(*) acts FROM group_families
       JOIN groups ON groups.id = head_id JOIN act_groups ON group_id = head_id
       WHERE member_id = ? AND NOT hidden GROUP BY groups.id ORDER BY acts DESC, name`,
    )
    .all(id);
