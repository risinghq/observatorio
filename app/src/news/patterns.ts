import type { Database, SQLQueryBindings } from "bun:sqlite";

import { VIOLENT_CRIMES } from "./act-reader.ts";
import { actFilter, type ActQuery } from "./acts-query.ts";
import { type AttackPatterns, findAttackPatterns } from "./attack-patterns.ts";
import { SHIFTS } from "./scenes.ts";

/** The first age of each band. The last one has no end. */
export const AGES = [0, 18, 25, 35, 45, 60] as const;

export type TradePattern = {
  trade: string;
  /** Acts with a victim of this trade. */
  acts: number;
  /** Of those, the ones where somebody died. */
  deadly: number;
  /** Acts in each part of the day, in the order of `SHIFTS`. */
  shifts: number[];
  /**
   * The parts of the day with more of these acts than chance would leave
   * there, were every trade attacked at the same hours.
   */
  marked: boolean[];
};
export type Patterns = {
  /** Violent acts that match, and those whose stories were read for this. */
  acts: number;
  read: number;
  /** Acts that say the part of the day, in the order of `SHIFTS`. */
  shifts: number[];
  trades: TradePattern[];
  settings: [setting: string, acts: number][];
  /** People killed whose age is known, by band and sex. */
  ages: { from: number; men: number; women: number }[];
  /** People killed, and those whose sex or age no story says. */
  dead: { people: number; noSex: number; noAge: number };
  attacks: AttackPatterns;
};

/** Who is attacked, when, in what kind of place, how and why. */
export function findPatterns(db: Database, q: ActQuery): Patterns {
  const { where, args } = actFilter(q);
  const matching = `SELECT id FROM acts WHERE ${where} AND crime IN (${VIOLENT_CRIMES})`;
  const all = <T>(sql: string) =>
    db.query<T, SQLQueryBindings[]>(sql).all(...args);
  const [size] = all<{ acts: number; read: number }>(
    `SELECT count(*) acts, count(scenes.stories) read
     FROM (${matching}) found LEFT JOIN scenes ON act_id = found.id`,
  );
  const shifts = all<{ shift: string; acts: number }>(
    `SELECT shift, count(*) acts FROM scenes
     WHERE act_id IN (${matching}) AND shift IS NOT NULL GROUP BY 1`,
  );
  const settings = all<{ setting: string; acts: number }>(
    `SELECT setting, count(*) acts FROM scenes
     WHERE act_id IN (${matching}) AND setting IS NOT NULL GROUP BY 1 ORDER BY 2 DESC, 1`,
  );

  return {
    ...size!,
    shifts: inOrder(shifts),
    trades: tradePatterns(
      all<TradeRow>(
        `SELECT trade, shift, count(*) acts, sum(deadly) deadly FROM (
           SELECT trade, shift, max(harm = 'muerto') deadly
           FROM victims JOIN scenes USING (act_id)
           WHERE act_id IN (${matching}) AND trade IS NOT NULL AND trade <> 'otro'
           GROUP BY act_id, trade)
         GROUP BY 1, 2`,
      ),
    ),
    settings: settings.map((s) => [s.setting, s.acts]),
    ...deaths(
      all<Dead>(
        `SELECT age, sex, count(*) people FROM victims
         WHERE act_id IN (${matching}) AND harm = 'muerto' GROUP BY 1, 2`,
      ),
    ),
    attacks: findAttackPatterns(db, matching, args),
  };
}

type TradeRow = {
  trade: string;
  shift: string | null;
  acts: number;
  deadly: number;
};
type Dead = { age: number | null; sex: string | null; people: number };

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

const inOrder = (rows: { shift: string | null; acts: number }[]) =>
  SHIFTS.map((s) => sum(rows.filter((r) => r.shift === s).map((r) => r.acts)));

function tradePatterns(rows: TradeRow[]): TradePattern[] {
  const trades = [...Map.groupBy(rows, (r) => r.trade)].map(([trade, own]) => ({
    trade,
    acts: sum(own.map((r) => r.acts)),
    deadly: sum(own.map((r) => r.deadly)),
    shifts: inOrder(own),
  }));
  const columns = SHIFTS.map((_, at) => sum(trades.map((t) => t.shifts[at]!)));

  return trades
    .map((t) => ({
      ...t,
      marked: t.shifts.map((n, at) =>
        isMarked(n, sum(t.shifts), columns[at]!, sum(columns)),
      ),
    }))
    .sort((a, b) => b.acts - a.acts || a.trade.localeCompare(b.trade));
}

/** With fewer acts than this, a cell is never marked. */
const ENOUGH = 10;
/** Adjusted residuals over 3 come by chance about once in 700 cells. */
const RARE = 3;

/** Whether a cell of a table holds more than its row and column explain. */
function isMarked(n: number, row: number, column: number, total: number) {
  const expected = (row * column) / total;
  const spread = Math.sqrt(expected * (1 - row / total) * (1 - column / total));
  return n >= ENOUGH && spread > 0 && (n - expected) / spread > RARE;
}

function deaths(rows: Dead[]): Pick<Patterns, "ages" | "dead"> {
  const count = (match: (d: Dead) => boolean) =>
    sum(rows.filter(match).map((d) => d.people));
  return {
    ages: AGES.map((from, at) => {
      const until = AGES[at + 1] ?? Infinity;
      const within = (sex: string) =>
        count(
          (d) =>
            d.sex === sex && d.age !== null && d.age >= from && d.age < until,
        );
      return { from, men: within("hombre"), women: within("mujer") };
    }),
    dead: {
      people: count(() => true),
      noSex: count((d) => d.sex === null),
      noAge: count((d) => d.sex !== null && d.age === null),
    },
  };
}
