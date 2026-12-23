import type { Database, SQLQueryBindings } from "bun:sqlite";

import {
  actFilter,
  withGroups,
  type Act,
  type ActQuery,
  type ActRow,
  type GroupRef,
} from "./acts-query.ts";
import { GRAVITY } from "./brief.ts";

/**
 * The reader also works back through old stories. One that came out more than
 * these days before the analyst last looked is history, not news.
 */
const FRESH_DAYS = 7;
/**
 * The press also returns to old crimes, for a trial or an anniversary. A crime
 * from more than these days before the last look is no new case.
 */
const RECENT_DAYS = 30;
const SHOWN = 50;

export type NewStep = {
  id: number;
  outcome: string;
  date: string;
  dated: number;
  summary: string;
};
export type NewCase = {
  act: Act & { groups: GroupRef[] };
  /** What a case already known did since. Empty when it is first told now. */
  steps: NewStep[];
  /** The crime happened long before the last look. */
  old: boolean;
};
export type NewCases = { query: string; total: number; cases: NewCase[] };

/** The moment up to which every story read is in a case, or null with none. */
export const readUntil = (db: Database): string | null =>
  db
    .query<{ first_read: string }, []>(
      `SELECT first_read FROM readings r WHERE first_read IS NOT NULL
       AND EXISTS (SELECT 1 FROM incidents i JOIN act_members ON incident_id = i.id
         WHERE i.article_id = r.article_id AND act_id IS NOT NULL)
       ORDER BY first_read DESC LIMIT 1`,
    )
    .get()?.first_read ?? null;

type FreshStep = NewStep & { act: number; known: number };

/** The steps that only stories first read after `since` tell. */
function freshSteps(db: Database, since: string): FreshStep[] {
  return db
    .query<FreshStep, [string]>(
      `WITH touched AS (
         SELECT DISTINCT act_id FROM readings r
         JOIN articles a ON a.id = r.article_id
         JOIN incidents i ON i.article_id = a.id
         JOIN act_members ON incident_id = i.id
         WHERE r.first_read > ?1 AND act_id IS NOT NULL
         AND a.published >= date(?1, '-${FRESH_DAYS} days')),
       told AS (
         SELECT m.act_id, m.step_id, min(coalesce(r.first_read, '')) first, min(a.published) published
         FROM touched JOIN act_members m USING (act_id)
         JOIN incidents i ON i.id = m.incident_id
         JOIN articles a ON a.id = i.article_id
         LEFT JOIN readings r ON r.article_id = a.id
         GROUP BY 1, 2)
       SELECT s.id, s.act_id act, s.outcome, s.date, s.dated, s.summary,
         EXISTS (SELECT 1 FROM told o WHERE o.act_id = s.act_id
           AND (o.first <= ?1 OR o.published < date(?1, '-${FRESH_DAYS} days'))) known
       FROM told JOIN act_steps s ON s.id = told.step_id AND s.act_id = told.act_id
       WHERE told.first > ?1 AND told.published >= date(?1, '-${FRESH_DAYS} days')
       ORDER BY s.date, s.id`,
    )
    .all(since);
}

/**
 * For each search an analyst follows, the cases that opened and the older ones
 * that moved since. A case under two searches is told in the first.
 */
export function whatsNew(
  db: Database,
  followed: string[],
  since: string,
): NewCases[] {
  const steps = Map.groupBy(freshSteps(db, since), (s) => s.act);
  const told = new Set<number>();
  const recent = new Date(Date.parse(since) - RECENT_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10);
  return followed.map((query) => {
    const q: ActQuery = Object.fromEntries(new URLSearchParams(query));
    const { where, args } = actFilter(q);
    const left = [...steps.keys()].filter((id) => !told.has(id));
    const acts = db
      .query<ActRow, SQLQueryBindings[]>(
        `SELECT * FROM acts WHERE id IN (SELECT value FROM json_each(?)) AND ${where}
         ORDER BY date < ?, ${GRAVITY}, stories DESC, date DESC, id`,
      )
      .all(JSON.stringify(left), ...args, recent);
    for (const a of acts) told.add(a.id);
    return {
      query,
      total: acts.length,
      cases: withGroups(db, acts.slice(0, SHOWN)).map((act) => ({
        act,
        old: act.date < recent,
        steps: steps
          .get(act.id)!
          .filter((s) => s.known)
          .map(({ act: _act, known: _known, ...step }) => step),
      })),
    };
  });
}
