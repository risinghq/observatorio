import type { Database, SQLQueryBindings } from "bun:sqlite";

import { VIOLENT_CRIMES } from "./act-reader.ts";
import { ACCUSED, actFilter, firstDay } from "./acts-query.ts";

const DAYS = "30";
/** Two acts of one company this close may be one attack told twice. */
export const SAME_ATTACK_DAYS = 4;
const DAY_MS = 86_400_000;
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
  dated: number;
  ubigeo: string | null;
};

/**
 * The transport companies attacked or threatened in the last days, first those
 * already hit before, which are hit again most. The next attack often comes in
 * another district, so their past counts wherever it was.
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
      .map(([key, own]) => {
        const history = past.get(key) ?? own;
        const last = own.at(-1)!;
        const company = {
          name: mostWritten(history),
          recent: own.length,
          total: history.length,
          last: last.date,
          place: last.ubigeo,
          groups: groupsOf(history, accused),
        };
        return { company, again: hitBefore(history, last.date) };
      })
      .sort(
        (a, b) =>
          Number(b.again) - Number(a.again) ||
          b.company.recent - a.company.recent ||
          b.company.last.localeCompare(a.company.last) ||
          a.company.name.localeCompare(b.company.name, "es"),
      )
      .map(({ company }) => company),
    acts: db
      .query<{ n: number }, SQLQueryBindings[]>(
        `SELECT count(*) n FROM (${matching})`,
      )
      .get(...recent.args)!.n,
    named: new Set(hits.map((hit) => hit.act)).size,
  };
}

/** Whether an earlier act, on a known day, is too far from the last to be it. */
const hitBefore = (history: Hit[], last: string): boolean =>
  history.some(
    ({ date, dated }) =>
      dated === 1 &&
      Date.parse(last) - Date.parse(date) > SAME_ATTACK_DAYS * DAY_MS,
  );

/** The companies of the acts that `matching` selects, oldest first. */
const hitsIn = (
  db: Database,
  matching: string,
  args: SQLQueryBindings[],
): Hit[] =>
  db
    .query<Hit, SQLQueryBindings[]>(
      `SELECT act_id act, company, name, date, dated, ubigeo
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
