import type { Deaths } from "../../../src/news/deaths.ts";

type Counts = { years: number[]; rows: Record<string, number[]> };

/** homicides.json (docs/series.md): the two official counts of homicides. */
export type Homicides = {
  built: string;
  /** By province, where the crime was. */
  ceic: Counts;
  /** By department, where the victim lived. */
  sinadef: Counts & { through: string };
};

/** The first year the collector holds whole. */
const FIRST_NEWS_YEAR = 2025;

/** With fewer official homicides than this, one case more moves the share too much. */
export const ENOUGH = 20;

/** The official year, and the year of news it is compared with. */
export function comparedYears({ ceic }: Homicides) {
  const official = ceic.years.at(-1)!;
  return { official, news: Math.max(official, FIRST_NEWS_YEAR) };
}

export type Coverage = {
  place: string;
  /** The dead the news tells. */
  told: number;
  /** The committee's homicides. */
  official: number;
  /** The homicides in the death records of the year of the news, if it is over. */
  records: number | null;
  /** The dead in the news for every 100 homicides, when there are enough. */
  share: number | null;
};

const sumWithin = (counts: Iterable<Deaths>, place: string) => {
  let sum = 0;
  for (const [code, n] of counts) if (code.startsWith(place)) sum += n;
  return sum;
};

const inYear = ({ years, rows }: Counts, year: number): Deaths[] => {
  const at = years.indexOf(year);
  return Object.entries(rows).map(([place, row]) => [place, row[at] ?? 0]);
};

/** What the news and the official counts say of one place. */
export function coverageOf(
  homicides: Homicides,
  deaths: Deaths[],
  place: string,
): Coverage {
  const years = comparedYears(homicides);
  const { sinadef } = homicides;
  const told = sumWithin(deaths, place);
  const official = sumWithin(inYear(homicides.ceic, years.official), place);
  const recorded = sinadef.through >= `${years.news}-12-31`;
  return {
    place,
    told,
    official,
    // The records say no home province here.
    records:
      recorded && place.length < 4
        ? sumWithin(inYear(sinadef, years.news), place)
        : null,
    share: official >= ENOUGH ? Math.round((100 * told) / official) : null,
  };
}

/** The parts of a place, the least covered first and those with few homicides last. */
export function coverageWithin(
  homicides: Homicides,
  deaths: Deaths[],
  place: string,
): Coverage[] {
  const digits = place.length + 2;
  const codes = [
    ...Object.keys(homicides.ceic.rows),
    ...deaths.map(([code]) => code),
  ];
  const parts = new Set(
    codes
      .filter((code) => code.length >= digits && code.startsWith(place))
      .map((code) => code.slice(0, digits)),
  );
  return [...parts]
    .map((part) => coverageOf(homicides, deaths, part))
    .filter((c) => c.official || c.told)
    .sort(
      (a, b) =>
        (a.share ?? Infinity) - (b.share ?? Infinity) ||
        b.official - a.official ||
        a.place.localeCompare(b.place),
    );
}
