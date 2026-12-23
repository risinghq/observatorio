import { CRIME_NAMES } from "../../../src/news/labels.ts";
import type { Group } from "../api.ts";
import { fold, plural } from "../format.ts";
import { placeName, type Places } from "../places.ts";
import type { Query } from "../router.ts";

export type Suggestion = {
  key: string;
  label: string;
  kind: string;
  /** The filter it sets. */
  sets: Query;
};

const LEVELS: Record<number, string> = {
  2: "Departamento",
  4: "Provincia",
  6: "Distrito",
};

/** " los pulpos ", so that a search for " pul" finds the start of a word. */
const spaced = (text: string) =>
  ` ${fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(" ")} `;

/** "extorsion trujillo" or "extorsión en Trujillo": both filters at once. */
function crimeAndPlace(text: string, places: Places): Suggestion[] {
  for (const [crime, name] of Object.entries(CRIME_NAMES)) {
    const said = spaced(name);
    if (!text.startsWith(said)) continue;
    const where = text.slice(said.length - 1).replace(/^ en /, " ");
    const [place] = [...places]
      .filter(([, n]) => spaced(n) === where)
      .map(([code]) => code)
      .sort((a, b) => a.length - b.length);
    if (place)
      return [
        {
          key: `c${crime}p${place}`,
          label: `${name} en ${placeName(places, place)}`,
          kind: "Delito y lugar",
          sets: { crime, place },
        },
      ];
  }
  return [];
}

/**
 * The groups, places and crimes with a word that starts as typed, then the
 * search for the words themselves. `best` is what Enter takes: a name only when
 * the typed text is a whole part of it, so that half a word never picks one.
 */
export function suggest(
  typed: string,
  groups: Group[],
  places: Places,
): { options: Suggestion[]; best: number } {
  const text = spaced(typed);
  if (!text.trim()) return { options: [], best: 0 };
  const whole = (name: string) => spaced(name).includes(text);
  const starts = (name: string) => spaced(name).includes(text.trimEnd());

  const names: Suggestion[] = [
    ...crimeAndPlace(text, places),
    ...groups
      .filter((g) => starts(g.name))
      .slice(0, 4)
      .map((g) => ({
        key: `g${g.id}`,
        label: g.name,
        kind: `Grupo, ${plural(g.acts + g.mentions, "hecho", "hechos")}`,
        sets: { group: String(g.id) },
      })),
    ...[...places]
      .filter(([, name]) => starts(name))
      .sort(
        ([a, nameA], [b, nameB]) =>
          Number(whole(nameB)) - Number(whole(nameA)) || a.length - b.length,
      )
      .slice(0, 4)
      .map(([code]) => ({
        key: `p${code}`,
        label: placeName(places, code),
        kind: LEVELS[code.length]!,
        sets: { place: code },
      })),
    ...Object.entries(CRIME_NAMES)
      .filter(([, name]) => starts(name))
      .map(([code, name]) => ({
        key: `c${code}`,
        label: name,
        kind: "Delito",
        sets: { crime: code },
      })),
  ];
  const exact = names.findIndex((n) => spaced(n.label.split(",")[0]!) === text);
  if (exact > 0) names.unshift(...names.splice(exact, 1));
  const best = names.findIndex(
    (n) => (n.sets.crime && n.sets.place) || whole(n.label),
  );
  return {
    options: [
      ...names,
      {
        key: "q",
        label: `«${typed.trim()}»`,
        kind: "Buscar en las noticias",
        sets: { q: typed.trim(), ver: "noticias" },
      },
    ],
    best: best < 0 ? names.length : best,
  };
}
