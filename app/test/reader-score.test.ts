import { expect, test } from "bun:test";

import type { Incident } from "../src/news/incidents.ts";
import { Places } from "../src/news/places.ts";
import {
  gradeDate,
  scoreReadings,
  type Fact,
} from "../src/news/reader-score.ts";

const PLACES = new Places([
  {
    ubigeo: "130102",
    nombre: "El Porvenir",
    provincia: "Trujillo",
    departamento: "La Libertad",
  },
]);
const place = {
  department: "La Libertad",
  province: "Trujillo",
  district: "El Porvenir",
};
const fact: Fact = {
  ...place,
  what: "Matan a un transportista en su cochera",
  main: true,
  crimes: ["homicidio", "sicariato"],
  news: "nuevo",
  happened: "2026-03-02",
  groups: ["Los Ejemplos"],
};
const incident: Incident = {
  ...place,
  crime: "sicariato",
  outcome: "ataque",
  evidence: "ayer",
  happened: "2026-03-03",
  news: "nuevo",
  date: null,
  summary: "Un transportista fue asesinado en su cochera.",
  method: null,
  weapon: null,
  target: null,
  spot: null,
  groups: [{ name: "«Los Ejemplos»", role: "presunto_autor" }],
  people: {},
};

test.each([
  ["2026-03-02", "2026-03-03", "right"],
  ["2026-03-02", "2026-03-05", "wrong"],
  ["2026-03-02", "2026-03", "vague"],
  ["2026-03", "2026-03-02", "too exact"],
  ["2026-03", null, "missing"],
  [null, "2026-03", "invented"],
])("a crime of %p told as %p is %p", (key, given, grade) => {
  expect(gradeDate(key, given)).toBe(grade);
});

test("a reading is scored fact by fact against the key", () => {
  const story = (id: number, facts: Fact[]) => ({
    id,
    published: "2026-03-04",
    facts,
  });
  const memory = { ...fact, main: false, what: "Asalto a un banco" };
  const { misses, ...score } = scoreReadings(
    [story(1, [fact, memory]), story(2, [fact]), story(3, [])],
    [
      { id: 1, incidents: [incident] },
      { id: 2, incidents: [] },
      { id: 3, incidents: [{ ...incident, summary: "Nada de eso." }] },
    ],
    PLACES,
  );
  expect(score).toEqual({
    facts: 2,
    found: 1,
    incidents: 2,
    extra: 1,
    crime: { right: 1 },
    news: { right: 1 },
    happened: { right: 1 },
    place: { right: 1 },
    groups: { right: 1 },
  });
  expect(misses).toEqual([
    "2 not found: Matan a un transportista en su cochera",
    "3 extra: Nada de eso.",
  ]);
});
