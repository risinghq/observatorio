import type { Database, SQLQueryBindings } from "bun:sqlite";

import { actFilter, dayAgo, type ActQuery } from "./acts-query.ts";

/** The news is collected whole from this day (docs/news.md). */
const SINCE = "2025-01-01";

/** Cases with explosives, then cases with shots. */
export type Pair = [explosives: number, shots: number];

/** What a story may say of a case. */
export const TRAITS = [
  "madrugada",
  "casa_o_negocio",
  "trabajando",
  "pago_unico",
  "heridos_o_muertos",
] as const;

type Trait = (typeof TRAITS)[number];

export type ExtortionWays = {
  cases: Pair;
  /** The cases with the trait, and those whose stories settle it. */
  traits: { trait: Trait; yes: Pair; known: Pair }[];
  /** Every half-year since the first. The current one is unfinished. */
  halves: { from: string; to: string; cases: Pair }[];
  /** By department, most cases first. */
  departments: { place: string; cases: Pair }[];
};

type Row = { date: string; place: string | null } & Record<
  Trait,
  number | null
>;

/**
 * Extortion with explosives beside extortion with shots, over all the time the
 * news covers: the period asked for is left out.
 */
export function findExtortionWays(db: Database, q: ActQuery): ExtortionWays {
  const explosives = casesOf(db, q, "explosivos");
  const shots = casesOf(db, q, "disparos");
  const count = (match: (row: Row) => boolean): Pair => [
    explosives.filter(match).length,
    shots.filter(match).length,
  ];
  const places = new Set(
    [...explosives, ...shots].flatMap((row) => row.place ?? []),
  );

  return {
    cases: count(() => true),
    traits: TRAITS.map((trait) => ({
      trait,
      yes: count((row) => row[trait] === 1),
      known: count((row) => row[trait] !== null),
    })),
    halves: halvesUntil(dayAgo(0)).map(({ from, to }) => ({
      from,
      to,
      cases: count((row) => row.date >= from && row.date <= to),
    })),
    departments: [...places]
      .map((place) => ({ place, cases: count((row) => row.place === place) }))
      .sort((a, b) => total(b.cases) - total(a.cases)),
  };
}

const total = ([explosives, shots]: Pair) => explosives + shots;

function casesOf(db: Database, q: ActQuery, way: string): Row[] {
  const { where, args } = actFilter({
    ...q,
    crime: "extorsion",
    way,
    from: SINCE,
    days: "",
    to: "",
    moved: "",
  });

  return db
    .query<Row, SQLQueryBindings[]>(
      `SELECT acts.date, substr(acts.ubigeo, 1, 2) place,
         scenes.shift = 'madrugada' madrugada,
         scenes.setting IN ('vivienda', 'negocio') casa_o_negocio,
         scenes.doing = 'trabajando' trabajando,
         attacks.period = 'unico' pago_unico,
         EXISTS (SELECT 1 FROM victims WHERE victims.act_id = acts.id
           AND harm IN ('herido', 'muerto')) heridos_o_muertos
       FROM acts LEFT JOIN scenes ON scenes.act_id = acts.id
         LEFT JOIN attacks ON attacks.act_id = acts.id
       WHERE ${where}`,
    )
    .all(...args);
}

function halvesUntil(today: string) {
  const halves: { from: string; to: string }[] = [];
  for (let year = Number(SINCE.slice(0, 4)); `${year}` <= today; year++)
    halves.push(
      { from: `${year}-01-01`, to: `${year}-06-30` },
      { from: `${year}-07-01`, to: `${year}-12-31` },
    );
  return halves.filter((half) => half.from <= today);
}
