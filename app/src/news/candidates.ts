import type { Database } from "bun:sqlite";

import { actsApart } from "./cases.ts";
import { crimeTime } from "./crime.ts";
import type { People } from "./incidents.ts";
import { Likeness, stems, type Words } from "./words.ts";

/** An incident to find the act of. */
export type Arrival = {
  id: number;
  act_id: number | null;
  article_id: number;
  ubigeo: string | null;
  published: string;
  outcome: string;
  date: string | null;
  happened: string | null;
  news: string | null;
  summary: string;
  spot: string | null;
  people: string | null;
};
type Row = {
  id: number;
  date: string;
  dated: number;
  ubigeo: string | null;
  spot: string | null;
  people: string | null;
  stories: number;
  /** JSON: the days of its steps, its groups, stories and summaries. */
  days: string;
  groups: string;
  articles: string;
  told: string;
};
/** What an arrival and an act are compared by. */
type Side = {
  ubigeo: string | null;
  days: number[];
  year: number | null;
  groups: Set<number>;
  dead: number;
  tellings: Words[];
};
type Known = Side & { id: number; stories: number; articles: Set<number> };

/** A story this many outlets told is a candidate for any act near it. */
const BIG = 5;
const CLOSE = 6;
const BIG_ONES = 3;
const LEAST_CLOSE = 0.2;
const LEAST_BIG = 0.12;
/**
 * Two outlets can tell one shooting in words that hardly match, so the acts of
 * the same days and province are candidates on much weaker likeness.
 */
const SAME_DAYS = 5;
const DAYS_APART = 4;
const LEAST_SAME_DAYS = 0.04;
/** A date the press gives can be wrong by a year around New Year. */
const YEARS_APART = 1;
/** A long case has many tellings; this many are enough to find its like. */
const SAMPLE = 20;

const dayOf = (iso: string) => Date.parse(iso.slice(0, 10)) / 86_400_000;
const deadOf = (people: string | null) =>
  (JSON.parse(people ?? "{}") as People).muertos ?? 0;

function shareOne<T>(a: Iterable<T>, b: Set<T>): boolean {
  for (const v of a) if (b.has(v)) return true;
  return false;
}

/** Whether two places can be one: a story may name only the department. */
function mayBeSamePlace(a: Side, b: Side): boolean {
  if (!a.ubigeo || !b.ubigeo) return true;
  const length = Math.min(a.ubigeo.length, b.ubigeo.length, 4);
  return a.ubigeo.slice(0, length) === b.ubigeo.slice(0, length);
}

const sameDays = (a: Side, b: Side) =>
  a.days.some((x) => b.days.some((y) => Math.abs(x - y) <= DAYS_APART));

export const yearsAgree = (a: number | null, b: number | null) =>
  !a || !b || Math.abs(a - b) <= YEARS_APART;

/** The year an act's crime happened, or null when the press does not say. */
export const actYear = (act: { date: string; dated: number }) =>
  act.dated && act.dated < 4 ? Number(act.date.slice(0, 4)) : null;

function arrivalYear(i: Arrival): number | null {
  const when =
    crimeTime(i) ??
    (i.outcome === "ataque" ? i.date : null) ??
    (i.news === "nuevo" ? i.published : null);
  return when ? Number(when.slice(0, 4)) : null;
}

/** Finds the few acts that may be a new incident's, by their words. */
export class Candidates {
  private readonly likeness: Likeness;
  private readonly acts = new Map<number, Known>();
  private readonly holders = new Map<string, Known[]>();
  private readonly big: Known[];

  constructor(private readonly db: Database) {
    const rows = db
      .query<Row, []>(
        `SELECT id, date, dated, ubigeo, spot, people, stories,
         (SELECT json_group_array(date) FROM act_steps WHERE act_id = acts.id) days,
         (SELECT json_group_array(group_id) FROM act_groups
          JOIN groups ON groups.id = group_id WHERE act_id = acts.id AND NOT hidden) groups,
         (SELECT json_group_array(article_id) FROM act_members
          JOIN incidents i ON i.id = incident_id WHERE act_id = acts.id) articles,
         (SELECT json_group_array(i.summary) FROM act_members
          JOIN incidents i ON i.id = incident_id WHERE act_id = acts.id) told
         FROM acts`,
      )
      .all()
      .map((r) => ({
        ...r,
        words: (JSON.parse(r.told) as string[]).map((t) =>
          stems(`${t} ${r.spot ?? ""}`),
        ),
      }));
    this.likeness = new Likeness(rows.flatMap((r) => r.words));
    for (const r of rows) {
      const act: Known = {
        id: r.id,
        ubigeo: r.ubigeo,
        stories: r.stories,
        days: [r.date, ...(JSON.parse(r.days) as string[])].map(dayOf),
        year: actYear(r),
        groups: new Set(JSON.parse(r.groups) as number[]),
        articles: new Set(JSON.parse(r.articles) as number[]),
        dead: deadOf(r.people),
        tellings: r.words.slice(0, SAMPLE).map((w) => this.likeness.words(w)),
      };
      this.acts.set(r.id, act);
      for (const w of new Set(act.tellings.flatMap((t) => [...t.all]))) {
        const held = this.holders.get(w);
        if (held) held.push(act);
        else this.holders.set(w, [act]);
      }
    }
    this.big = [...this.acts.values()].filter((a) => a.stories >= BIG);
  }

  /** The ids of the acts to ask about, the likeliest first. */
  of(i: Arrival): number[] {
    const mine = i.act_id ? this.acts.get(i.act_id) : undefined;
    const words = stems(`${i.summary} ${i.spot ?? ""}`);
    const side: Side = {
      ubigeo: i.ubigeo,
      days: [i.date ?? i.published, crimeTime(i)]
        .filter((d) => d?.length === 10 || (d && d.length > 10))
        .map((d) => dayOf(d!)),
      year: arrivalYear(i),
      groups: mine?.groups ?? new Set(),
      dead: deadOf(i.people),
      tellings: [this.likeness.words(words)],
    };
    const apart = new Set(i.act_id ? actsApart(this.db, i.act_id) : []);
    const articles = mine?.articles ?? [i.article_id];
    const possible = (other: Known) =>
      other !== mine &&
      !apart.has(other.id) &&
      !shareOne(articles, other.articles) &&
      yearsAgree(side.year, other.year);

    const shared = new Map<Known, number>();
    for (const w of words)
      for (const other of this.holders.get(w) ?? [])
        shared.set(other, (shared.get(other) ?? 0) + this.likeness.weight(w));
    const likely = [...shared]
      .filter(([other]) => possible(other))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 100)
      .map(([other]) => other);

    const found: Known[] = [];
    const add = (others: Known[], least: number, most: number) =>
      found.push(
        ...others
          .filter((other) => !found.includes(other))
          .map((other) => ({ other, score: this.score(side, other) }))
          .filter((r) => r.score > least)
          .sort((a, b) => b.score - a.score)
          .slice(0, most)
          .map((r) => r.other),
      );
    add(likely, LEAST_CLOSE, CLOSE);
    add(
      this.big.filter(
        (other) =>
          possible(other) &&
          (!side.ubigeo ||
            side.ubigeo.slice(0, 2) === other.ubigeo?.slice(0, 2) ||
            shareOne(side.groups, other.groups)),
      ),
      LEAST_BIG,
      BIG_ONES,
    );
    // Without one shared word the likeness is nothing, so `shared` holds all.
    add(
      [...shared.keys()].filter(
        (other) =>
          sameDays(side, other) &&
          mayBeSamePlace(side, other) &&
          possible(other),
      ),
      LEAST_SAME_DAYS,
      SAME_DAYS,
    );
    return found.map((other) => other.id);
  }

  private score(a: Side, b: Known): number {
    let score = 0;
    for (const s of a.tellings)
      for (const t of b.tellings)
        score = Math.max(score, this.likeness.between(s, t));
    const [x, y] = [a.ubigeo ?? "", b.ubigeo ?? ""];
    if (x && y && x.slice(0, 2) !== y.slice(0, 2)) score *= 0.6;
    else if (x.length >= 4 && x.slice(0, 4) === y.slice(0, 4)) score *= 1.15;
    if (shareOne(a.groups, b.groups)) score *= 1.2;
    if (a.dead > 1 && a.dead === b.dead) score *= 1.25;
    return score * (1 + 0.05 * Math.log(b.stories));
  }
}
