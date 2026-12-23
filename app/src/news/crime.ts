import { armsOf } from "./arms.ts";
import { PEOPLE, type People } from "./incidents.ts";
import { namedYear, recallsStep } from "./named-year.ts";

/** What a story tells of a crime, with its place found. */
export type Telling = {
  id: number;
  article_id: number;
  published: string;
  crime: string;
  outcome: string;
  date: string | null;
  ubigeo: string | null;
  district: string | null;
  summary: string;
  method: string | null;
  weapon: string | null;
  target: string | null;
  spot: string | null;
  people: string | null;
  /** What the reader answers since its fourth version; null before it. */
  happened: string | null;
  news: string | null;
};

const DAY = 86_400_000;
/** The furthest a crime got, first. */
const SOLVED = ["condena", "captura"];
const POLICE_STEPS = [...SOLVED, "incautacion"];
/** What a story says before anyone knows why; any other crime goes first. */
const UNEXPLAINED = ["ataque_armado", "otro"];
/** An arrest this soon is part of the crime's own news. */
const FRESH_DAYS = 7;

export function mostUsed<T>(values: T[]): T {
  const counts = new Map<T, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]![0];
}

const storyCount = (told: Telling[]) =>
  new Set(told.map((i) => i.article_id)).size;
const datesOf = (told: Telling[]) => told.flatMap((i) => i.date ?? []).sort();

/** Stories disagree on a count: most of them win, and the higher on a tie. */
function countPeople(told: Telling[]): People {
  const counted = told.map((i) => JSON.parse(i.people ?? "{}") as People);
  return Object.fromEntries(
    PEOPLE.flatMap((part) => {
      const counts = counted
        .flatMap((p) => p[part] ?? [])
        .sort((a, b) => b - a);
      return counts.length ? [[part, mostUsed(counts)]] : [];
    }),
  );
}

/** The story that gives the most facts. */
function fullest(told: Telling[]): Telling {
  const facts = (i: Telling) =>
    [i.date, i.method, i.weapon, i.district].filter(Boolean).length;
  return told.toSorted(
    (a, b) => facts(b) - facts(a) || b.summary.length - a.summary.length,
  )[0]!;
}

/**
 * Whether a step was news when its stories came out, though none dates it. The
 * summaries that name an old year say so, and one in five is enough: the rest
 * tell an anniversary without its year. Any other lone story may only recall
 * an old arrest.
 */
function isFresh(told: Telling[]): boolean {
  const answered = told.filter((i) => i.news);
  if (answered.length) return answered.some((i) => i.news !== "recuerdo");
  const old = told.filter((i) => namedYear(i.summary, i.published));
  return old.length * 5 >= told.length
    ? old.some((i) => !recallsStep(i.summary))
    : storyCount(told) > 1;
}

/** One moment of a crime: the attack, an arrest, the trial. */
function describeStep(told: Telling[]) {
  const dates = datesOf(told);
  return {
    id: Math.min(...told.map((i) => i.id)),
    outcome: told.some((i) => i.outcome === "captura")
      ? "captura"
      : mostUsed(told.map((i) => i.outcome)),
    date: dates.length
      ? mostUsed(dates)
      : told.map((i) => i.published).sort()[0]!,
    dated: dates.length ? 1 : 0,
    summary: fullest(told).summary,
    stories: storyCount(told),
    fresh: isFresh(told),
  };
}
type Step = ReturnType<typeof describeStep>;

/** The arrests of one day in one crime are one step, however each is told. */
function joinSameDay(told: Telling[][]): Telling[][] {
  const steps = Map.groupBy(told, (t) => {
    const { outcome, date } = describeStep(t);
    return `${outcome} ${date.slice(0, 10)}`;
  });
  return [...steps.values()].map((same) => same.flat());
}

/**
 * The old year that most stories of a crime name, when none gives a date. One
 * story among many may only recall another crime.
 */
function yearsNamed(told: Telling[]): string[] {
  const years = told.flatMap((i) =>
    i.date ? [] : (namedYear(i.summary, i.published) ?? []),
  );
  return years.length * 2 > told.length ? years : [];
}

/**
 * When the crime happened. `dated` says how much of the date the press gives:
 * 1 the day, 2 the month, 3 the year, 0 nothing, so it is the publication's.
 */
function crimeDate(attacks: Telling[], steps: Step[], happened: string[]) {
  const dates = datesOf(attacks);
  if (dates.length) return { date: mostUsed(dates), dated: 1 };
  if (happened.length) {
    const longest = Math.max(...happened.map((h) => h.length));
    const date = mostUsed(happened.filter((h) => h.length === longest));
    if (longest === 4) return { date: `${date}-01-01`, dated: 3 };
    if (longest === 7) {
      // The first news of the crime gives the day that a later story omits.
      const first = steps
        .filter(
          (s) =>
            s.dated &&
            !POLICE_STEPS.includes(s.outcome) &&
            s.date.startsWith(date),
        )
        .map((s) => s.date)
        .sort()[0];
      return first
        ? { date: first, dated: 1 }
        : { date: `${date}-01`, dated: 2 };
    }
    return { date, dated: 1 };
  }
  const known = steps.filter((s) => s.dated);
  const { date, dated } = (known.length ? known : steps).toSorted((a, b) =>
    a.date.localeCompare(b.date),
  )[0]!;
  return { date, dated };
}

/**
 * The last arrest, seizure or sentence after the crime was news. A lone story
 * without a date may only recall an old arrest, so it does not count.
 */
function lastMove(date: string, steps: Step[]): string | null {
  const fresh = new Date(Date.parse(date.slice(0, 10)) + FRESH_DAYS * DAY)
    .toISOString()
    .slice(0, 10);
  const moves = steps.filter(
    (s) =>
      POLICE_STEPS.includes(s.outcome) &&
      (s.dated || s.fresh) &&
      s.date.slice(0, 10) > fresh,
  );
  return (
    moves
      .map((s) => s.date)
      .sort()
      .at(-1) ?? null
  );
}

/**
 * One crime from the steps the press told, each a set of stories. Its date,
 * place and summary come from the attack when a story tells it, never from a
 * later arrest elsewhere.
 */
export function describeCrime(
  told: Telling[][],
  happened: Map<number, string>,
) {
  const all = told.flat();
  const joined = joinSameDay(told);
  const steps = joined.map((t) => ({ ...describeStep(t), told: t }));
  const byStories = joined.toSorted((a, b) => storyCount(b) - storyCount(a));
  const main =
    byStories.find((s) => s.some((i) => i.outcome === "ataque")) ??
    byStories[0]!;
  const attacks = all.filter((i) => i.outcome === "ataque");
  const best = fullest(main);
  const places =
    [main, attacks, all]
      .map((from) => from.flatMap((i) => i.ubigeo ?? []))
      .find((found) => found.length) ?? [];
  const finest = Math.max(0, ...places.map((p) => p.length));
  const crimes = all.map((i) => i.crime);
  const named = crimes.filter((c) => !UNEXPLAINED.includes(c));
  const targets = all.flatMap((i) => i.target ?? []);
  const lines = targets.filter((t) => t !== "otro" && t !== "particular");
  const compared = all.flatMap((i) => happened.get(i.id) ?? []);
  const when = crimeDate(
    attacks,
    steps,
    compared.length ? compared : yearsNamed(all),
  );
  const method = best.method ?? all.find((i) => i.method)?.method ?? null;
  const weapon = best.weapon ?? all.find((i) => i.weapon)?.weapon ?? null;
  const act = {
    id: Math.min(...all.map((i) => i.id)),
    crime: named.length
      ? mostUsed(named)
      : UNEXPLAINED.find((c) => crimes.includes(c))!,
    outcome:
      SOLVED.find((o) => steps.some((s) => s.outcome === o)) ??
      mostUsed(all.map((i) => i.outcome)),
    ...when,
    moved: lastMove(when.date, steps),
    told: all
      .map((i) => i.published)
      .sort()[0]!
      .slice(0, 10),
    ubigeo: finest ? mostUsed(places.filter((p) => p.length === finest)) : null,
    summary: best.summary,
    method,
    weapon,
    arms: armsOf(weapon, method),
    // One story may say "un hombre" where another says "un transportista".
    target: targets.length ? mostUsed(lines.length ? lines : targets) : null,
    spot: best.spot ?? all.find((i) => i.spot)?.spot ?? null,
    people: JSON.stringify(countPeople(all)),
    stories: storyCount(all),
  };
  return { act, steps };
}
