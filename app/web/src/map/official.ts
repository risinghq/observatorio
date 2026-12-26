import { useEffect, useState } from "react";

import { inPlace } from "../places.ts";
import type { Counts, SeriesIndex } from "./data.ts";
import { getSeries } from "./series.ts";

/** The crimes the police publish reports of, by their name there. */
export const REPORTED: Record<string, string> = {
  extorsion: "Extorsión",
  robo: "Robo",
  secuestro: "Secuestro",
  estafa: "Estafa",
};

const YEAR = 12;

/** The reports of one crime in the last year on file and in the one before. */
export type Official = {
  crime: string;
  reports: number;
  before: number;
  first: string;
  last: string;
};

const load = (() => {
  const files = new Map<string, Promise<unknown>>();
  return <T>(name: string): Promise<T> => {
    const kept =
      files.get(name) ??
      getSeries<T>(name).catch((err: unknown) => {
        files.delete(name);
        throw err;
      });
    files.set(name, kept);
    return kept as Promise<T>;
  };
})();

async function official(crime: string, place: string): Promise<Official[]> {
  const { months, modalities } = await load<SeriesIndex>("sidpol.json");
  const file = modalities.find((m) => m.name === REPORTED[crime])?.file;
  if (!file || months.length < 2 * YEAR) return [];
  const { rows } = await load<Counts>(file);
  const from = months.length - YEAR;
  let reports = 0;
  let before = 0;
  for (const [ubigeo, row] of Object.entries(rows)) {
    if (!inPlace(ubigeo, place)) continue;
    row.forEach((n, month) => {
      if (month >= from) reports += n;
      else if (month >= from - YEAR) before += n;
    });
  }
  return [
    { crime, reports, before, first: months[from]!, last: months.at(-1)! },
  ];
}

/**
 * How many reports the police took of each crime in a place. Empty while it
 * loads, and for good where the series are not built.
 */
export function useOfficial(crimes: string[], place: string): Official[] {
  const [figures, setFigures] = useState<Official[]>([]);
  const asked = crimes.join();
  useEffect(() => {
    let live = true;
    const names = asked ? asked.split(",") : [];
    Promise.all(names.map((crime) => official(crime, place)))
      .then((all) => live && setFigures(all.flat()))
      .catch(() => live && setFigures([]));
    return () => {
      live = false;
    };
  }, [asked, place]);
  return figures;
}
