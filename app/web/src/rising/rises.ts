import type { Counts } from "../map/data.ts";

/** A district whose recent reports are well above what its own past year predicts. */
export type Rise = {
  ubigeo: string;
  reports: number;
  expected: number;
  /** Months in a row it has met the rule, this one included. */
  months: number;
};

/** What followed the alerts of the last year that can be judged. */
export type Record12 = {
  alerts: number;
  held: number;
  others: number;
  othersHeld: number;
};

export const RECENT = 3;
const BEFORE = 12;
const MIN_REPORTS = 10;
const MIN_RATIO = 1.5;
/** How many times the usual swing of a count the jump must be. */
const MIN_SWINGS = 4;
/** After an alert, reports this far above the expected count as still high. */
const STILL_HIGH = 1.25;

type Rows = [ubigeo: string, counts: number[]][];

function sum(row: number[], from: number, to: number): number {
  let total = 0;
  for (let month = from; month < to; month++) total += row[month] ?? 0;
  return total;
}

/**
 * Reports of each district in the months `from` to `to`, and those it would
 * have if it kept the share of the country's reports it had in the year before
 * `end - RECENT`. The share takes out the changes of the whole country.
 */
function against(rows: Rows, end: number, from: number, to: number) {
  const start = end - RECENT;
  const before = rows.map(([, row]) => sum(row, start - BEFORE, start));
  const seen = rows.map(([, row]) => sum(row, from, to));
  const total = (list: number[]) => list.reduce((a, b) => a + b, 0);
  const scale = total(seen) / (total(before) || 1);
  return seen.map((reports, at) => ({
    reports,
    expected: before[at]! * scale,
  }));
}

/** Compares the last months before `end` with the year before them. */
const recentAt = (rows: Rows, end: number) =>
  against(rows, end, end - RECENT, end);

function isRise({ reports, expected }: { reports: number; expected: number }) {
  const swing = Math.sqrt(Math.max(expected, 0.5));
  return (
    reports >= MIN_REPORTS &&
    reports >= MIN_RATIO * expected &&
    reports - expected >= MIN_SWINGS * swing
  );
}

/** The districts on the rise at the end of the file, the largest excess first. */
export function rises({ rows }: Counts, months: number): Rise[] {
  const list = Object.entries(rows);
  const now = recentAt(list, months);
  const found = new Map<number, Omit<Rise, "ubigeo">>(
    now.flatMap((figures, at) =>
      isRise(figures) ? [[at, { ...figures, months: 1 }] as const] : [],
    ),
  );

  let running = [...found.keys()];
  for (let end = months - 1; running.length && end >= RECENT + BEFORE; end--) {
    const past = recentAt(list, end);
    running = running.filter((at) => isRise(past[at]!));
    for (const at of running) found.get(at)!.months++;
  }

  return [...found]
    .map(([at, rise]) => ({ ubigeo: list[at]![0], ...rise }))
    .sort((a, b) => b.reports - b.expected - (a.reports - a.expected));
}

/**
 * How many alerts were still high in the three months after them, over the last
 * twelve months that have those three. The others are the districts with as many
 * reports and no alert.
 */
export function pastRecord({ rows }: Counts, months: number): Record12 {
  const list = Object.entries(rows);
  const record: Record12 = { alerts: 0, held: 0, others: 0, othersHeld: 0 };
  const last = months - RECENT;

  for (let end = Math.max(last - 11, RECENT + BEFORE); end <= last; end++) {
    const now = recentAt(list, end);
    const next = against(list, end, end, end + RECENT);
    now.forEach((figures, at) => {
      if (figures.reports < MIN_REPORTS) return;
      const { reports, expected } = next[at]!;
      const high = reports >= STILL_HIGH * expected ? 1 : 0;
      if (isRise(figures)) {
        record.alerts++;
        record.held += high;
      } else {
        record.others++;
        record.othersHeld += high;
      }
    });
  }
  return record;
}
