import type { Telling } from "./crime.ts";
import type { Link } from "./same-crime.ts";
import { Sets } from "./sets.ts";

/** A date the press gives can be wrong by a year around New Year. */
const YEARS_APART = 1;
/** One story in many may recall another crime of the same people. */
const LEAST_SHARE = 0.1;

/** The year a step's stories give for the crime, if enough of them do. */
function crimeYear(step: Telling[], happened: Map<number, string>) {
  const years = step.flatMap((i) => {
    const date =
      (i.outcome === "ataque" ? i.date : null) ?? happened.get(i.id) ?? null;
    return date ? [Number(date.slice(0, 4))] : [];
  });
  if (years.length < step.length * LEAST_SHARE) return undefined;
  return years.sort((a, b) => a - b)[Math.floor(years.length / 2)];
}

/** The analyst's links, then the pairs of steps that most links join. */
function strongestFirst(links: Link[], sets: Sets): Link[] {
  const pair = (l: Link) =>
    [sets.root(l.a), sets.root(l.b)].sort((x, y) => x - y).join(" ");
  const pairs = Map.groupBy(links, pair);
  const strength = new Map(
    links.map((l) => [l, l.sure ? Infinity : pairs.get(pair(l))!.length]),
  );
  return links.toSorted((x, y) =>
    strength.get(x) === strength.get(y)
      ? 0
      : strength.get(y)! - strength.get(x)!,
  );
}

/**
 * Puts the steps of one crime together, as the comparison linked them. An
 * arrest can belong to two crimes of the same people, and must not make them
 * one: crimes of different years never join, unless an analyst says so.
 */
export function joinSteps<T extends Telling>(
  steps: T[][],
  links: Link[],
  apart: [number, number][],
  happened: Map<number, string>,
): T[][][] {
  const sets = new Sets(apart);
  const years = new Map<number, number>();
  for (const step of steps) {
    for (const i of step) sets.join(step[0]!.id, i.id);
    const year = crimeYear(step, happened);
    if (year) years.set(sets.root(step[0]!.id), year);
  }
  for (const { a, b, sure } of strongestFirst(links, sets)) {
    const [x, y] = [years.get(sets.root(a)), years.get(sets.root(b))];
    if (!sure && x && y && Math.abs(x - y) > YEARS_APART) continue;
    sets.join(a, b);
    const year = x ?? y;
    if (year && sets.root(a) === sets.root(b)) years.set(sets.root(a), year);
  }
  return [...Map.groupBy(steps, ([first]) => sets.root(first!.id)).values()];
}
