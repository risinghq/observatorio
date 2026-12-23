import type { Database } from "bun:sqlite";

import { join } from "./cases.ts";
import { Likeness, stems, type Words } from "./words.ts";

type Row = {
  id: number;
  act: number;
  article: number;
  ubigeo: string | null;
  published: string;
  date: string | null;
  happened: string | null;
  summary: string;
  spot: string | null;
};
type Told = Row & { day: number; words: Words };

/** From here on, two summaries of the same days and place tell one act. */
const SAME = 0.5;
const DAYS = 4;

const dayOf = (iso: string) => Date.parse(iso.slice(0, 10)) / 86_400_000;

/** Whether two days can be the same, when both stories give one. */
const mayBeSameDay = (a: string | null, b: string | null) =>
  a?.length !== 10 || b?.length !== 10 || Math.abs(dayOf(a) - dayOf(b)) <= 1;

function mayBeSame(a: Told, b: Told): boolean {
  const otherDistrict =
    a.ubigeo?.length === 6 && b.ubigeo?.length === 6 && a.ubigeo !== b.ubigeo;
  return (
    a.article !== b.article &&
    !otherDistrict &&
    mayBeSameDay(a.date, b.date) &&
    mayBeSameDay(a.happened, b.happened)
  );
}

/**
 * Joins the new incidents told in nearly the words of another story, as the
 * outlets that print one agency's news do. No model is asked about them.
 */
export function joinSameWords(db: Database, arrived: number[]) {
  const rows = db
    .query<Row, []>(
      `SELECT i.id, act_id act, article_id article, m.ubigeo, happened, date, summary, spot,
         coalesce(a.published, substr(a.fetched_at, 1, 10)) published
       FROM act_members m JOIN incidents i ON i.id = m.incident_id
       JOIN articles a ON a.id = article_id WHERE act_id IS NOT NULL`,
    )
    .all()
    .map((r) => ({ ...r, stems: stems(`${r.summary} ${r.spot ?? ""}`) }));
  const likeness = new Likeness(rows.map((r) => r.stems));
  const told: Told[] = rows.map((r) => ({
    ...r,
    day: dayOf(r.published),
    words: likeness.words(r.stems),
  }));
  const bucket = (t: Told, day: number) =>
    `${t.ubigeo?.slice(0, 2) ?? ""} ${day}`;
  const byDay = Map.groupBy(told, (t) => bucket(t, t.day));
  const near = (t: Told) =>
    Array.from(
      { length: 2 * DAYS + 1 },
      (_, i) => byDay.get(bucket(t, t.day - DAYS + i)) ?? [],
    ).flat();

  const fresh = new Set(arrived);
  const asked = db.query(
    "UPDATE act_members SET asked = 1 WHERE incident_id = ?",
  );
  const reason = { how: "palabras", why: null, sure: true } as const;
  db.transaction(() => {
    for (const t of told) {
      if (!fresh.has(t.id)) continue;
      const alike = near(t)
        .filter((other) => mayBeSame(t, other))
        .map((o) => ({ act: o.act, score: likeness.between(t.words, o.words) }))
        .filter(({ score }) => score >= SAME)
        .sort((a, b) => b.score - a.score);
      if (alike.some(({ act }) => join(db, t.id, act, reason))) asked.run(t.id);
    }
  }).immediate();
}
