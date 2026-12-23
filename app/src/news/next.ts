import type { Database, SQLQueryBindings } from "bun:sqlite";

import { ACCUSED, actFilter, dayAgo, type ActQuery } from "./acts-query.ts";

const BASE = 90;
const RECENT = 30;
const AHEAD = 30;
/** The months just passed that the ranking is tried on. */
const TRIES = 3;
/** With fewer acts than this, the share found says nothing. */
const ENOUGH = 30;

type Row = { id: number; date: string; ubigeo: string; crime: string };
type Top = { name: string; acts: number } | null;
export type NextPlace = {
  ubigeo: string;
  acts: number;
  recent: number;
  last: string;
  crime: Top;
  /** The one accused of most acts, when of more than one. */
  group: Top;
};
/** Of `acts` of the next month, how many fell in the districts named. */
export type Check = { found: number; acts: number; named: number };

export type Next = {
  places: NextPlace[];
  /** Acts of those days whose district nobody states. */
  unplaced: number;
  /** All the districts there are to choose from. */
  districts: number;
  check: Check | null;
};

/**
 * The districts where more of the same is likeliest: those with most acts in
 * the last 90 days. On live data this found twice the acts of the next month
 * that the largest recent rise did. The period asked for does not count.
 */
export function nextPlaces(db: Database, asked: ActQuery): Next {
  const q: ActQuery = { ...asked, days: "", moved: "", to: dayAgo(0) };
  const { where, args } = actFilter({
    ...q,
    from: dayAgo(BASE + TRIES * AHEAD),
  });
  const rows = db
    .query<Row, SQLQueryBindings[]>(
      `SELECT id, date, crime, ifnull(ubigeo, '') ubigeo FROM acts WHERE ${where}`,
    )
    .all(...args);
  const since = rows.filter((r) => r.date >= dayAgo(BASE));
  const placed = rows.filter((r) => r.ubigeo.length === 6);
  return {
    places: ranked(placed.filter((r) => r.date >= dayAgo(BASE))).map((acts) =>
      described(db, acts),
    ),
    unplaced: since.filter((r) => r.ubigeo.length < 6).length,
    districts: db
      .query<{ n: number }, [string]>(
        "SELECT count(*) n FROM places WHERE length(ubigeo) = 6 AND ubigeo GLOB ?",
      )
      .get(`${/^\d+$/.test(q.place ?? "") ? q.place : ""}*`)!.n,
    check: tried(placed),
  };
}

/**
 * The acts of each district named, the most first. A quarter of the districts
 * with acts, so that a small province is not simply listed whole.
 */
function ranked(rows: Row[]): Row[][] {
  const districts = [...Map.groupBy(rows, (r) => r.ubigeo).values()].sort(
    (a, b) => b.length - a.length || a[0]!.ubigeo.localeCompare(b[0]!.ubigeo),
  );
  const named = Math.min(10, Math.max(3, Math.ceil(districts.length / 4)));
  return districts.slice(0, named);
}

/** Names the districts as of some months ago and looks at what came next. */
function tried(rows: Row[]): Check | null {
  const check: Check = { found: 0, acts: 0, named: 0 };
  for (let back = 1; back <= TRIES; back++) {
    const between = (from: number, to: number) =>
      rows.filter((r) => r.date >= dayAgo(from) && r.date < dayAgo(to));
    const cut = back * AHEAD;
    const named = ranked(between(cut + BASE, cut)).map((r) => r[0]!.ubigeo);
    const next = between(cut, cut - AHEAD);
    check.acts += next.length;
    check.found += next.filter((r) => named.includes(r.ubigeo)).length;
    check.named = Math.max(check.named, named.length);
  }
  return check.acts >= ENOUGH ? check : null;
}

function described(db: Database, acts: Row[]): NextPlace {
  // "Otro delito" says the least, so any other crime goes before it.
  const known = acts.filter((r) => r.crime !== "otro");
  const crimes = Map.groupBy(known, (r) => r.crime);
  const [crime] = [...crimes].sort((a, b) => b[1].length - a[1].length);
  const group = db
    .query<{ name: string; acts: number }, [string]>(
      `SELECT name, count(DISTINCT act_id) acts FROM act_groups
       JOIN groups ON groups.id = group_id
       WHERE NOT hidden AND ${ACCUSED} AND act_id IN (SELECT value FROM json_each(?))
       GROUP BY group_id HAVING acts > 1 ORDER BY 2 DESC, 1 LIMIT 1`,
    )
    .get(JSON.stringify(acts.map((r) => r.id)));
  return {
    ubigeo: acts[0]!.ubigeo,
    acts: acts.length,
    recent: acts.filter((r) => r.date >= dayAgo(RECENT)).length,
    last: acts.reduce((last, r) => (r.date > last ? r.date : last), ""),
    crime: crime ? { name: crime[0], acts: crime[1].length } : null,
    group,
  };
}
