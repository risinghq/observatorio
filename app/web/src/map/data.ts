/** Shapes and arithmetic of the map's series files (docs/series.md). */

export type SeriesIndex = {
  built: string;
  months: string[];
  modalities: { name: string; file: string; total: number }[];
};

export type Counts = { rows: Record<string, number[]> };

export type Population = {
  years: number[];
  rows: Record<string, (number | null)[]>;
};

/** turnos.json: the live layer's span, which is shorter than sidpol.json's. */
export type ShiftIndex = {
  built: string;
  months: string[];
  shifts: string[];
  modalities: { name: string; file: string }[];
};

/** Per district, one count per shift for each month of the ShiftIndex. */
export type ShiftCounts = { rows: Record<string, number[][]> };

/** A shift split over the months a period shares with the layer. */
export type ShiftSplit = { first: string; last: string; counts: number[] };

export type Period = { label: string; from: number; to: number };

export type Measure = "rate" | "reports";

export type Figures = { reports: number; rate: number | null };

/** Below this many reports a rate swings on one case, so the map greys it out. */
export const MIN_REPORTS = 5;

const MONTH_NAMES = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "set",
  "oct",
  "nov",
  "dic",
];

export function monthName(month: string): string {
  const [year, m] = month.split("-");
  return `${MONTH_NAMES[Number(m) - 1]} ${year}`;
}

/** The last twelve months first, then each calendar year, newest first. */
export function periods(months: string[]): Period[] {
  const last = months.length - 1;
  const out: Period[] = [
    {
      label: `Últimos 12 meses (${monthName(months[Math.max(0, last - 11)]!)} – ${monthName(months[last]!)})`,
      from: Math.max(0, last - 11),
      to: last,
    },
  ];
  const years = [...new Set(months.map((m) => m.slice(0, 4)))].reverse();
  for (const year of years) {
    const from = months.findIndex((m) => m.startsWith(year));
    const to = from + months.filter((m) => m.startsWith(year)).length - 1;
    const whole = to - from === 11;
    const label = whole
      ? year
      : `${year} (${MONTH_NAMES[Number(months[from]!.slice(5)) - 1]}–${MONTH_NAMES[Number(months[to]!.slice(5)) - 1]})`;
    out.push({ label, from, to });
  }
  return out;
}

function sum(values: number[], from: number, to: number): number {
  let total = 0;
  for (let i = from; i <= to; i++) total += values[i] ?? 0;
  return total;
}

/** Population of the period's last year, or the nearest earlier year on file. */
function populationAt(
  pop: Population,
  ubigeo: string,
  year: number,
): number | null {
  const row = pop.rows[ubigeo];
  if (!row) return null;
  for (let i = pop.years.length - 1; i >= 0; i--) {
    if (pop.years[i]! <= year && row[i]) return row[i]!;
  }
  return null;
}

function rate(reports: number, population: number | null): number | null {
  if (!population || reports < MIN_REPORTS) return null;
  return (reports / population) * 100_000;
}

export function districtFigures(
  counts: Counts,
  pop: Population,
  months: string[],
  period: Period,
): Map<string, Figures> {
  const year = Number(months[period.to]!.slice(0, 4));
  const out = new Map<string, Figures>();
  for (const [ubigeo, row] of Object.entries(counts.rows)) {
    const reports = sum(row, period.from, period.to);
    out.set(ubigeo, {
      reports,
      rate: rate(reports, populationAt(pop, ubigeo, year)),
    });
  }
  return out;
}

/** Reports per month across every district, in the index's month order. */
export function nationalByMonth(counts: Counts, months: number): number[] {
  const out = new Array<number>(months).fill(0);
  for (const row of Object.values(counts.rows)) {
    for (let i = 0; i < months; i++) out[i]! += row[i] ?? 0;
  }
  return out;
}

export function nationalFigures(
  figures: Map<string, Figures>,
  pop: Population,
  months: string[],
  period: Period,
): Figures {
  const year = Number(months[period.to]!.slice(0, 4));
  let reports = 0;
  for (const f of figures.values()) reports += f.reports;
  let population = 0;
  for (const ubigeo of Object.keys(pop.rows)) {
    population += populationAt(pop, ubigeo, year) ?? 0;
  }
  return { reports, rate: rate(reports, population) };
}

/**
 * Reports per shift for one district, or for every district when `ubigeo` is
 * null, over the months the period (indices into `months`) shares with the
 * layer. Null when they share none.
 */
export function shiftSplit(
  index: ShiftIndex,
  counts: ShiftCounts,
  ubigeo: string | null,
  months: string[],
  period: Period,
): ShiftSplit | null {
  const start = months[period.from]!;
  const end = months[period.to]!;
  const from = index.months.findIndex((m) => m >= start);
  const to = index.months.filter((m) => m <= end).length - 1;
  if (from === -1 || to < from) return null;
  const rows =
    ubigeo === null ? Object.values(counts.rows) : [counts.rows[ubigeo]];
  const out = new Array<number>(index.shifts.length).fill(0);
  for (const row of rows) {
    for (let i = from; i <= to; i++) {
      row?.[i]?.forEach((n, k) => (out[k]! += n));
    }
  }
  return { first: index.months[from]!, last: index.months[to]!, counts: out };
}

/** Quantile thresholds of the positive values: up to `classes - 1` distinct cuts. */
export function breaks(values: number[], classes = 5): number[] {
  const sorted = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return [];
  const cuts: number[] = [];
  for (let k = 1; k < classes; k++) {
    const cut = sorted[Math.floor((k * sorted.length) / classes)]!;
    if (cut > (cuts.at(-1) ?? sorted[0]!)) cuts.push(cut);
  }
  return cuts;
}

/** Colour tokens from few to many, for the classes between `breaks`. */
export const RAMP = [
  "--ramp-1",
  "--ramp-2",
  "--ramp-3",
  "--ramp-4",
  "--ramp-5",
];
export const NONE = "--ramp-none";
/** A district whose rate stays out for having few reports. */
export const FEW = "--ramp-few";

/** Zero has its own colour; the strongest class is always in use. */
export function rampColour(value: number, cuts: number[]): string {
  if (value === 0) return NONE;
  const k = cuts.filter((cut) => value >= cut).length;
  return RAMP[k + RAMP.length - 1 - cuts.length]!;
}

const NUMBER = new Intl.NumberFormat("es-PE");
const DECIMAL = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 1 });

export function formatCount(n: number): string {
  return NUMBER.format(n);
}

export function formatRate(n: number | null): string {
  return n === null ? "—" : DECIMAL.format(n);
}
