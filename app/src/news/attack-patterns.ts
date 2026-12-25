import type { Database, SQLQueryBindings } from "bun:sqlite";

import { PERIODS } from "./attacks.ts";

type Period = (typeof PERIODS)[number];

export type Demand = {
  period: Period;
  /** Extortions that name an amount in soles. */
  acts: number;
  /** The amounts that a quarter, a half and three quarters do not pass. */
  quarters: [low: number, middle: number, high: number];
};
export type AttackPatterns = {
  /** Acts read for how they were done, and those of them that are no extortion. */
  read: number;
  readForMotive: number;
  /** Why, without the extortions: their motive is the crime itself. */
  motives: [motive: string, acts: number][];
  vehicles: [vehicle: string, acts: number][];
  /** "3" holds three or more. */
  attackers: [attackers: string, acts: number][];
  /** In the order of `PERIODS`, without those nobody asked for. */
  demands: Demand[];
};

/**
 * The attacks each filter keeps. The counts below use the same conditions, so
 * that a count opens as many acts as it says.
 */
export const ATTACK_FILTERS = {
  motive: actsWhere("crime <> 'extorsion' AND motive = ?"),
  vehicle: actsWhere("vehicle = ?"),
  attackers: actsWhere(
    "attackers > 0 AND min(attackers, 3) = CAST(? AS INTEGER)",
  ),
  demand: actsWhere(
    "crime = 'extorsion' AND currency = 'soles' AND amount > 0 AND period = ?",
  ),
};

/** An act waiting to be read again keeps its old answer but has no `stories`. */
function actsWhere(condition: string): string {
  return `SELECT act_id FROM attacks JOIN acts ON acts.id = act_id
    WHERE attacks.stories IS NOT NULL AND ${condition}`;
}

type Row = {
  crime: string;
  motive: string | null;
  vehicle: string | null;
  attackers: number | null;
  amount: number | null;
  currency: string | null;
  period: Period | null;
};

/** How the acts that `matching` selects were done, and why. */
export function findAttackPatterns(
  db: Database,
  matching: string,
  args: SQLQueryBindings[],
): AttackPatterns {
  const rows = db
    .query<Row, SQLQueryBindings[]>(
      `SELECT crime, motive, vehicle, attackers, amount, currency, period
       FROM attacks JOIN acts ON acts.id = act_id
       WHERE attacks.stories IS NOT NULL AND act_id IN (${matching})`,
    )
    .all(...args);
  const extortions = rows.filter((row) => row.crime === "extorsion");
  const others = rows.filter((row) => row.crime !== "extorsion");

  return {
    read: rows.length,
    readForMotive: others.length,
    motives: mostFirst(others.map((row) => row.motive)),
    vehicles: mostFirst(rows.map((row) => row.vehicle)),
    attackers: mostFirst(
      rows.map((row) =>
        row.attackers ? String(Math.min(row.attackers, 3)) : null,
      ),
    ).sort(([a], [b]) => a.localeCompare(b)),
    demands: PERIODS.flatMap((period) => demandOf(extortions, period) ?? []),
  };
}

function mostFirst(values: (string | null)[]): [string, number][] {
  const known = values.filter((value) => value !== null);
  return [...Map.groupBy(known, (value) => value)]
    .map(([value, own]): [string, number] => [value, own.length])
    .sort(([a, m], [b, n]) => n - m || a.localeCompare(b));
}

function demandOf(extortions: Row[], period: Period): Demand | null {
  const amounts = extortions
    .filter((row) => row.period === period && row.currency === "soles")
    .flatMap((row) => row.amount || [])
    .sort((a, b) => a - b);
  if (!amounts.length) return null;

  const upTo = (share: number) =>
    amounts[Math.ceil(share * amounts.length) - 1]!;
  return {
    period,
    acts: amounts.length,
    quarters: [upTo(0.25), upTo(0.5), upTo(0.75)],
  };
}
