import type { Database, SQLQueryBindings } from "bun:sqlite";

import { VIOLENT_CRIMES } from "./act-reader.ts";
import {
  ACCUSED,
  actFilter,
  type Backing,
  dayAgo,
  firstDay,
} from "./acts-query.ts";
import { COMPANIES_SINCE, SAME_ATTACK_DAYS } from "./attacked-companies.ts";

const DAYS = "30";
const DAY_MS = 86_400_000;
/**
 * The days after an attack when transport companies are hit again most. Both
 * these days and the signs are measured in docs/news.md, "The extra danger".
 */
const CARE = { first: 5, last: 14 };
/** Who is extorted as a business. A shooting of anyone else is no sign of it. */
const BUSINESSES = [
  "transporte",
  "comercio",
  "construccion",
  "educacion",
  "espectaculos",
];

/** Where today falls: in the days that need most care, before them or after. */
export type CareState = "ahora" | "pronto" | "despues";
/** What companies hit again had more often: a past attack, or a written note. */
export type Sign = "antes" | "nota";
export type Victim = {
  /** Its last act of the period, which every other field speaks of. */
  act: number;
  crime: string;
  outcome: string;
  date: string;
  ubigeo: string | null;
  target: string | null;
  /** Only transport companies are named. The rest are a case and a place. */
  company: string | null;
  amount: number | null;
  currency: "soles" | "dolares" | null;
  period: string | null;
  threats: string[];
  groups: { id: number; name: string; backing: Backing }[];
  /** Earlier acts against the company, on days too far apart to be this one. */
  earlier: number;
  signs: Sign[];
  care: { state: CareState; from: string; to: string };
};
export type FollowUp = { today: string; from: string; victims: Victim[] };

type Row = Omit<Victim, "threats" | "groups" | "signs" | "care"> & {
  key: string | null;
  threats: string;
};

/**
 * The victims hit or threatened in the last days, those to protect now first.
 * It holds no summary, title or spot, since those can name a shop or a family.
 */
export function followUp(
  db: Database,
  asked: { place?: string } = {},
): FollowUp {
  const today = dayAgo(0);
  const rows = lastPerCompany(victimRows(db, asked.place));
  const accused = accusedIn(db, rows);

  const victims = rows.map(({ key: _key, threats, ...row }): Victim => {
    const ways = JSON.parse(threats) as string[];
    const signs: Sign[] = [];
    if (row.earlier) signs.push("antes");
    if (ways.includes("nota")) signs.push("nota");

    return {
      ...row,
      threats: ways,
      groups: accused.get(row.act) ?? [],
      signs,
      care: careOf(row.date, today),
    };
  });

  return {
    today,
    from: firstDay({ days: DAYS })!,
    victims: victims.sort(
      (a, b) =>
        ORDER.indexOf(a.care.state) - ORDER.indexOf(b.care.state) ||
        Number(b.signs.length > 0) - Number(a.signs.length > 0) ||
        b.date.localeCompare(a.date) ||
        b.act - a.act,
    ),
  };
}

const ORDER: CareState[] = ["ahora", "pronto", "despues"];

const daysAfter = (date: string, days: number): string =>
  new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);

function careOf(date: string, today: string): Victim["care"] {
  const from = daysAfter(date, CARE.first);
  const to = daysAfter(date, CARE.last);
  const state = today < from ? "pronto" : today > to ? "despues" : "ahora";

  return { state, from, to };
}

/** Each act and the company it hit, newest first. Two companies are two victims. */
function victimRows(db: Database, place?: string): Row[] {
  const { where, args } = actFilter({ todo: "1", days: DAYS, place });

  return db
    .query<Row, SQLQueryBindings[]>(
      `SELECT acts.id act, crime, outcome, date, ubigeo, target,
         mine.company key, mine.name company, amount, currency, period,
         (SELECT json_group_array(threat) FROM threats
          WHERE act_id = acts.id) threats,
         (SELECT count(*) FROM act_companies theirs
          JOIN acts past ON past.id = theirs.act_id
          WHERE theirs.company = mine.company AND past.dated = 1
          AND past.crime IN (${VIOLENT_CRIMES})
          AND past.date >= '${COMPANIES_SINCE}'
          AND past.date < date(acts.date, '-${SAME_ATTACK_DAYS} days')) earlier
       FROM acts
       LEFT JOIN act_companies mine
         ON mine.act_id = acts.id AND target = 'transporte'
       LEFT JOIN attacks ON attacks.act_id = acts.id
       WHERE ${where} AND dated = 1 AND outcome <> 'condena'
       AND (crime = 'extorsion' OR (crime IN (${VIOLENT_CRIMES})
         AND target IN (SELECT value FROM json_each(?))))
       ORDER BY date DESC, acts.id DESC`,
    )
    .all(...args, JSON.stringify(BUSINESSES));
}

/** A company hit twice is one victim, whose days count from the last attack. */
function lastPerCompany(rows: Row[]): Row[] {
  const seen = new Set<string>();

  return rows.filter(({ key }) => {
    if (key === null) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

type Accusation = Victim["groups"][number] & { act: number };

function accusedIn(db: Database, rows: Row[]): Map<number, Victim["groups"]> {
  const accusations = db
    .query<Accusation, [string]>(
      `SELECT act_id act, groups.id, name, backing FROM act_groups
       JOIN groups ON groups.id = group_id
       WHERE NOT hidden AND ${ACCUSED}
       AND act_id IN (SELECT value FROM json_each(?)) ORDER BY name`,
    )
    .all(JSON.stringify(rows.map(({ act }) => act)));
  const byAct = Map.groupBy(accusations, ({ act }) => act);

  return new Map(
    [...byAct].map(([act, own]) => [
      act,
      own.map(({ act: _act, ...group }) => group),
    ]),
  );
}
