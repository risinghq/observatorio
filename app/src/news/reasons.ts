import type { Database } from "bun:sqlite";

import { FIRST_NAMES } from "./first-names.ts";
import { NOT_PERSON, OMITTED } from "./person-names.ts";

// The model gives a reason for each join. It sees the title of the story, which
// may name a person, and so may its reason. What the stories of the case say
// went through `nameless`, so a name in the reason that none of them has goes.

// "WhatsApp" is no name: a capital follows its first letters.
const WORD = String.raw`\p{Lu}\p{Ll}+(?!\p{L})`;
const NAME = new RegExp(
  String.raw`(?<!\p{L})${WORD}(?: (?:(?:de|del|de la|de los|y) )?${WORD})*`,
  "gu",
);
const SENTENCE_START = /(?:^|[.:;(] ?)$/;

/** The words of an act's stories. */
function wordsOf(db: Database, act: number): Set<string> {
  const told = db
    .query<{ told: string }, [number]>(
      `SELECT concat_ws(' ', summary, method, spot, department, province, district,
         (SELECT group_concat(name, ' ') FROM incident_groups WHERE incident_id = i.id)) told
       FROM act_members m JOIN incidents i ON i.id = m.incident_id WHERE act_id = ?`,
    )
    .all(act);
  return new Set(
    told.flatMap((r) => r.told.toLowerCase().match(/\p{L}+/gu) ?? []),
  );
}

const placesOf = (db: Database) =>
  new Set(
    db
      .query<{ place: string }, []>(
        `SELECT department place FROM incidents WHERE place IS NOT NULL
         UNION SELECT province FROM incidents WHERE province IS NOT NULL
         UNION SELECT district FROM incidents WHERE district IS NOT NULL`,
      )
      .all()
      .map((r) => r.place),
  );

function onlyKnown(why: string, told: Set<string>[], places: Set<string>) {
  const isKnown = (word: string) =>
    NOT_PERSON.test(word) || told.some((t) => t.has(word.toLowerCase()));
  return why.replace(NAME, (name, at: number) => {
    if (places.has(name)) return name;
    const capitals = name.match(new RegExp(WORD, "gu"))!;
    // "Coincide el lugar": any word opens a sentence with a capital.
    const opens =
      SENTENCE_START.test(why.slice(0, at)) && !FIRST_NAMES.has(capitals[0]!);
    if (capitals.slice(opens ? 1 : 0).every(isKnown)) return name;
    return opens ? `${capitals[0]} ${OMITTED}` : OMITTED;
  });
}

/** The reason with only the names of places and those these acts' stories have. */
export const reasonFor = (db: Database, why: string, acts: number[]) =>
  onlyKnown(
    why,
    acts.map((act) => wordsOf(db, act)),
    placesOf(db),
  );

/** Applies the rule to every stored reason, and returns how many changed. */
export function cleanReasons(db: Database): number {
  const rows = db
    .query<{ id: number; act: number; why: string }, []>(
      `SELECT incident_id id, act_id act, why FROM act_members
       WHERE why > '' AND act_id IS NOT NULL`,
    )
    .all();
  const places = placesOf(db);
  const told = new Map<number, Set<string>>();
  const changes = rows.flatMap(({ id, act, why }) => {
    let words = told.get(act);
    if (!words) told.set(act, (words = wordsOf(db, act)));
    const clean = onlyKnown(why, [words], places);
    return clean === why ? [] : [{ id, why, clean }];
  });
  const set = db.query(
    "UPDATE act_members SET why = ? WHERE incident_id = ? AND why = ?",
  );
  db.transaction(() => {
    for (const { id, why, clean } of changes) set.run(clean, id, why);
  }).immediate();
  return changes.length;
}
