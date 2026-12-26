import { CRIME_NAMES, TARGET_NAMES } from "../../../src/news/labels.ts";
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

/** Words between two names: "extorsión en Lima", "robo contra el comercio". */
const LINKING = /^ (?:en|de|del|a|al|contra|por|y|el|la|los|las) /;
const ARTICLE = /^ (?:el|la|los|las) /;

/** What people call those attacked, beside the name of the filter. */
const TARGET_WORDS: Record<string, string[]> = {
  transporte: ["transportista", "transportistas"],
  comercio: ["comerciante", "comerciantes", "negocio", "negocios"],
  construccion: ["obra", "obras"],
  mineria: ["minero", "mineros", "minera", "mineras"],
  educacion: ["colegio", "colegios", "escuela", "escuelas"],
};

const TARGETS = Object.entries(TARGET_NAMES)
  .filter(([code]) => code !== "otro")
  .map(([code, name]) => ({
    code,
    name,
    words: [name, ...(TARGET_WORDS[code] ?? [])],
  }));

type Named = { filter: string; value: string; said: string };

/** Every name a filter answers to, the longest first. */
function filterNames(groups: Group[], places: Places): Named[] {
  const named = (filter: string, entries: [string, string][]): Named[] =>
    entries.map(([value, name]) => ({ filter, value, said: spaced(name) }));
  const gangs = named(
    "group",
    groups.map((g) => [String(g.id), g.name]),
  );
  return [
    ...named("crime", Object.entries(CRIME_NAMES)),
    ...TARGETS.flatMap(({ code, words }) =>
      named(
        "target",
        words.map((word) => [code, word]),
      ),
    ),
    // A department goes before the province and the district of its name.
    ...named(
      "place",
      [...places].sort(([a], [b]) => a.length - b.length),
    ),
    ...gangs,
    ...gangs.map((g) => ({ ...g, said: g.said.replace(ARTICLE, " ") })),
  ].sort((a, b) => b.said.length - a.said.length);
}

/**
 * "extorsion transporte lima" sets three filters at once. Any word that names
 * nothing leaves the text to the search of the news.
 */
function severalFilters(
  text: string,
  groups: Group[],
  places: Places,
): Suggestion[] {
  const names = filterNames(groups, places);
  const sets: Query = {};
  let rest = text;
  while (rest.trim()) {
    const next = names.find((n) => !sets[n.filter] && rest.startsWith(n.said));
    if (next) sets[next.filter] = next.value;
    else if (!LINKING.test(rest)) return [];
    rest = next ? rest.slice(next.said.length - 1) : rest.replace(LINKING, " ");
  }
  if (Object.keys(sets).length < 2) return [];
  const { crime, target, group, place } = sets;
  const what = [
    crime && CRIME_NAMES[crime as keyof typeof CRIME_NAMES],
    target &&
      `contra ${TARGET_NAMES[target as keyof typeof TARGET_NAMES].toLowerCase()}`,
    group && groups.find((g) => String(g.id) === group)?.name,
  ]
    .filter(Boolean)
    .join(", ");
  return [
    {
      key: "several",
      label: place ? `${what} en ${placeName(places, place)}` : what,
      kind: "Casos",
      sets,
    },
  ];
}

/**
 * Those attacked, the groups, the places and the crimes with a word that starts
 * as typed, then the search for the words themselves. `best` is what Enter
 * takes: a name only when the typed text is a whole part of it, so that half a
 * word never picks one.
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
    ...severalFilters(text, groups, places),
    ...TARGETS.filter(({ words }) => words.some(starts)).map(
      ({ code, name }) => ({
        key: `t${code}`,
        label: name,
        kind: "A quién atacan",
        sets: { target: code },
      }),
    ),
    ...groups
      .filter((g) => starts(g.name))
      .slice(0, 4)
      .map((g) => ({
        key: `g${g.id}`,
        label: g.name,
        kind: `Grupo, ${plural(g.acts + g.mentions, "caso", "casos")}`,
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
  const target = TARGETS.find(({ words }) => words.some(whole))?.code;
  const best = names.findIndex(
    ({ sets, label }) =>
      Object.keys(sets).length > 1 ||
      (sets.target ? sets.target === target : whole(label)),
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
