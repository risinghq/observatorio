import { groupKey } from "./group-names.ts";
import { crimeDate, type Incident, type Reading } from "./incidents.ts";
import { fold, type Named, type Places } from "./places.ts";

/** One crime of a story, as the answer key has it. */
export type Fact = Named & {
  what: string;
  /** The story is about it, and does not only recall it. */
  main: boolean;
  /** Every defensible type, the best one first. */
  crimes: string[];
  news: Incident["news"];
  /** AAAA-MM-DD, AAAA-MM or AAAA, as exact as the story allows. */
  happened: string | null;
  groups: string[];
};
export type KeyStory = {
  /** The article's id in the news file. */
  id: number;
  published: string;
  facts: Fact[];
};

/** Answers to one question about the main facts the reader found. */
type Tally = Record<string, number>;
export type Score = {
  /** Main facts of the key, and how many the reader found. */
  facts: number;
  found: number;
  /** Incidents the reader gave, and those no fact of the key explains. */
  incidents: number;
  extra: number;
  crime: Tally;
  news: Tally;
  happened: Tally;
  place: Tally;
  groups: Tally;
  /** What the reader got wrong, to read one by one. */
  misses: string[];
};

const DAY = 86_400_000;
const stems = (text: string) =>
  new Set(
    fold(text)
      .split(" ")
      .filter((w) => w.length > 3)
      .map((w) => w.slice(0, 6)),
  );

/** Night crimes are told with either day, so one day apart is right. */
export function gradeDate(key: string | null, given: string | null): string {
  if (!key) return given ? "invented" : "right";
  if (!given) return "missing";
  if (key === given) return "right";
  if (key.length === 10 && given.length === 10)
    return Math.abs(Date.parse(key) - Date.parse(given)) <= DAY
      ? "right"
      : "wrong";
  if (key.startsWith(given)) return "vague";
  return given.startsWith(key) ? "too exact" : "wrong";
}

export function gradePlace(key: string | null, given: string | null): string {
  if (!key) return given ? "finer" : "right";
  if (!given) return "missing";
  if (key === given) return "right";
  if (key.startsWith(given)) return "vague";
  return given.startsWith(key) ? "finer" : "wrong";
}

const keysOf = (names: string[]) =>
  new Set(names.map(groupKey).filter((k) => k));

/** How sure it is that a fact and an incident are one; 2 is enough. */
function resemblance(fact: Fact, incident: Incident, places: Places): number {
  const place = gradePlace(places.find(fact), places.find(incident));
  const date = gradeDate(fact.happened, incident.happened);
  const said = stems(incident.summary);
  const shared = [...stems(fact.what)].filter((w) => said.has(w)).length;
  return (
    (fact.crimes.includes(incident.crime) ? 1.5 : 0) +
    (place === "wrong" ? -1 : 0.5) +
    (fact.happened && date === "right" ? 0.5 : 0) +
    Math.min(shared, 4) * 0.5
  );
}

/** The best pairs first, each fact and each incident once. */
function pair(facts: Fact[], incidents: Incident[], places: Places) {
  const pairs = facts
    .flatMap((fact) =>
      incidents.map((incident) => ({
        fact,
        incident,
        score: resemblance(fact, incident, places),
      })),
    )
    .filter((p) => p.score >= 2)
    .sort((a, b) => b.score - a.score);
  const used = new Set<object>();
  return pairs.filter(({ fact, incident }) => {
    if (used.has(fact) || used.has(incident)) return false;
    used.add(fact).add(incident);
    return true;
  });
}

const count = (tally: Tally, grade: string) =>
  (tally[grade] = (tally[grade] ?? 0) + 1);

/** Compares what the reader took from the key's stories with the key. */
export function scoreReadings(
  key: KeyStory[],
  readings: Reading[],
  places: Places,
): Score {
  const read = new Map(readings.map((r) => [r.id, r.incidents]));
  const score: Score = {
    facts: 0,
    found: 0,
    incidents: 0,
    extra: 0,
    crime: {},
    news: {},
    happened: {},
    place: {},
    groups: {},
    misses: [],
  };
  for (const story of key) {
    const incidents = (read.get(story.id) ?? []).map((incident) => ({
      ...incident,
      happened: crimeDate(incident),
    }));
    const pairs = pair(story.facts, incidents, places);
    const miss = (what: string) => score.misses.push(`${story.id} ${what}`);
    score.incidents += incidents.length;
    score.extra += incidents.length - pairs.length;
    for (const i of incidents)
      if (!pairs.some((p) => p.incident === i)) miss(`extra: ${i.summary}`);
    for (const fact of story.facts.filter((f) => f.main)) {
      score.facts += 1;
      const incident = pairs.find((p) => p.fact === fact)?.incident;
      if (!incident) {
        miss(`not found: ${fact.what}`);
        continue;
      }
      score.found += 1;
      const grade = (
        question: "crime" | "news" | "happened" | "place",
        grade: string,
        expected: string | null,
        given: string | null,
      ) => {
        count(score[question], grade);
        if (grade !== "right" && grade !== "finer")
          miss(`${question} ${grade}: ${given}, key ${expected}: ${fact.what}`);
      };
      const right = (ok: boolean) => (ok ? "right" : "wrong");
      grade(
        "crime",
        right(fact.crimes.includes(incident.crime)),
        fact.crimes.join("/"),
        incident.crime,
      );
      grade(
        "news",
        right(fact.news === incident.news),
        fact.news,
        incident.news,
      );
      // A new crime without a day is of the month its story came out.
      const month = (at: string | null) =>
        fact.news === "nuevo" && at && story.published.startsWith(at)
          ? at.length < 10
            ? null
            : at
          : at;
      grade(
        "happened",
        gradeDate(month(fact.happened), month(incident.happened)),
        fact.happened,
        incident.happened,
      );
      const [at, givenAt] = [places.find(fact), places.find(incident)];
      grade("place", gradePlace(at, givenAt), at, givenAt);
      const [named, given] = [
        keysOf(fact.groups),
        keysOf(incident.groups.map((g) => g.name)),
      ];
      for (const g of named)
        count(score.groups, given.has(g) ? "right" : "missing");
      for (const g of given) if (!named.has(g)) count(score.groups, "invented");
    }
  }
  return score;
}
