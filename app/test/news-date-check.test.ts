import { expect, test } from "bun:test";

import type { Ask } from "../src/news/ask.ts";
import { dateChecked } from "../src/news/date-check.ts";
import {
  crimeDate,
  type Incident,
  type Note,
  type Reading,
} from "../src/news/incidents.ts";

const note = (id: number): Note => ({
  id,
  outlet: "ejemplo",
  published: "2026-03-02",
  title: "Capturan a un presunto extorsionador",
  text: "La Policía lo capturó el lunes por un ataque de enero.",
});
const INCIDENT = {
  crime: "extorsion",
  evidence: "el lunes",
  happened: "2026-03-02",
  news: "nuevo",
  summary: "Un hombre fue detenido por un ataque.",
} as Incident;
const READINGS: Reading[] = [
  { id: 1, incidents: [INCIDENT, INCIDENT] },
  { id: 2, incidents: [] },
];
const CHECK = { evidence: "enero", happened: "2026-01", news: "paso" } as const;

const readWith = (
  ask: Ask,
  readings = READINGS,
  log: (line: string) => void = () => {},
) =>
  dateChecked(
    async () => readings,
    ask,
    "checker",
    log,
  )([note(1), note(2)], "reader");

test("the check's date and kind of news replace the reader's", async () => {
  const asked: { id: number }[][] = [];
  const ask = (async ({ input }: { input: { id: number }[] }) => {
    asked.push(input);
    return { checks: [{ key: "1-1", ...CHECK }] };
  }) as unknown as Ask;

  expect(await readWith(ask)).toEqual([
    { id: 1, incidents: [INCIDENT, { ...INCIDENT, ...CHECK }] },
    { id: 2, incidents: [] },
  ]);
  // A story without crimes has nothing to check.
  expect(asked.map((notes) => notes.map((n) => n.id))).toEqual([[1]]);
});

test("the reader's answers stand when the check fails", async () => {
  const lines: string[] = [];
  const ask: Ask = async () => {
    throw new Error("no quota");
  };

  expect(await readWith(ask, READINGS, (line) => lines.push(line))).toEqual(
    READINGS,
  );
  expect(lines).toEqual(["dates not checked: no quota"]);
});

test("a date counts only when the story's words speak of time", () => {
  const dateFrom = (evidence: string | null) =>
    crimeDate({ evidence, happened: "2026-03-02" });

  expect(dateFrom("la madrugada del sábado")).toBe("2026-03-02");
  expect(dateFrom("el 2 de marzo")).toBe("2026-03-02");
  expect(dateFrom("le hallaron un arma y 14 municiones")).toBeNull();
  expect(dateFrom(null)).toBeNull();
});
