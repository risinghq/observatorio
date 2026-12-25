import type { Database, SQLQueryBindings } from "bun:sqlite";

import { VIOLENT_CRIMES } from "./act-reader.ts";
import { ACCUSED, actFilter, firstDay } from "./acts-query.ts";

const DAYS = "30";
/** The corpus is whole from here on. */
export const COMPANIES_SINCE = "2025-01-01";

export type AttackedCompany = {
  /** As most of its stories write it. */
  name: string;
  /** Acts in the period, and all since `COMPANIES_SINCE` anywhere. */
  recent: number;
  total: number;
  /** The last act of the period: its day and place. */
  last: string;
  place: string | null;
  /** Who the press accuses in any of its acts, most first. */
  groups: { id: number; name: string; acts: number }[];
};
export type AttackedCompanies = {
  from: string;
  since: string;
  companies: AttackedCompany[];
  /** Attacks on transport in the period, and those that name a company. */
  acts: number;
  named: number;
};

type Hit = {
  act: number;
  company: string;
  name: string;
  date: string;
  ubigeo: string | null;
};

/**
 * The transport companies attacked or threatened in the last days. A company
 * hit once is hit again sooner than chance would have it, often in another
 * district, so their past counts wherever it was.
 */
export function attackedCompanies(
  db: Database,
  asked: { days?: string; place?: string },
): AttackedCompanies {
  const days = /^\d{1,3}$/.test(asked.days ?? "") ? asked.days! : DAYS;
  // Only acts whose day is known: an old attack told again is not recent.
  const recent = actFilter({ todo: "1", days, place: asked.place });
  const matching = `SELECT id FROM acts WHERE ${recent.where}
    AND dated = 1 AND target = 'transporte' AND crime IN (${VIOLENT_CRIMES})`;
  const hits = hitsIn(db, matching, recent.args);

  const all = actFilter({ todo: "1", from: COMPANIES_SINCE });
  const past = Map.groupBy(
    hitsIn(
      db,
      `SELECT id FROM acts WHERE ${all.where} AND crime IN (${VIOLENT_CRIMES})`,
      all.args,
    ),
    (hit) => hit.company,
  );
  const accused = accusedOf(db);

  return {
    from: firstDay({ days })!,
    since: COMPANIES_SINCE,
    companies: [...Map.groupBy(hits, (hit) => hit.company)]
      .map(([company, own]) => {
        const history = past.get(company) ?? own;
        const last = own.at(-1)!;
        return {
          name: mostWritten(history),
          recent: own.length,
          total: history.length,
          last: last.date,
          place: last.ubigeo,
          groups: groupsOf(history, accused),
        };
      })
      .sort(
        (a, b) =>
          b.recent - a.recent ||
          b.last.localeCompare(a.last) ||
          a.name.localeCompare(b.name, "es"),
      ),
    acts: db
      .query<{ n: number }, SQLQueryBindings[]>(
        `SELECT count(*) n FROM (${matching})`,
      )
      .get(...recent.args)!.n,
    named: new Set(hits.map((hit) => hit.act)).size,
  };
}

/** The companies of the acts that `matching` selects, oldest first. */
const hitsIn = (
  db: Database,
  matching: string,
  args: SQLQueryBindings[],
): Hit[] =>
  db
    .query<Hit, SQLQueryBindings[]>(
      `SELECT act_id act, company, name, date, ubigeo
       FROM act_companies JOIN acts ON acts.id = act_id
       WHERE act_id IN (${matching}) ORDER BY date, act_id`,
    )
    .all(...args);

type Accusation = { act: number; id: number; name: string };

const accusedOf = (db: Database): Map<number, Accusation[]> =>
  Map.groupBy(
    db
      .query<Accusation, []>(
        `SELECT act_id act, groups.id, name FROM act_groups
         JOIN groups ON groups.id = group_id
         WHERE NOT hidden AND ${ACCUSED}
         AND act_id IN (SELECT act_id FROM act_companies)`,
      )
      .all(),
    (accusation) => accusation.act,
  );

const groupsOf = (hits: Hit[], accused: Map<number, Accusation[]>) =>
  [
    ...Map.groupBy(
      hits.flatMap((hit) => accused.get(hit.act) ?? []),
      (accusation) => accusation.id,
    ),
  ]
    .map(([id, own]) => ({ id, name: own[0]!.name, acts: own.length }))
    .sort((a, b) => b.acts - a.acts || a.name.localeCompare(b.name, "es"));

const mostWritten = (hits: Hit[]): string =>
  [...Map.groupBy(hits, (hit) => hit.name)].sort(
    ([a, m], [b, n]) => n.length - m.length || a.localeCompare(b, "es"),
  )[0]![0];
