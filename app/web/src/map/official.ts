import { useEffect, useState } from "react";

import { inPlace } from "../places.ts";
import { RECENT } from "../rising/rises.ts";
import type { Counts, SeriesIndex } from "./data.ts";
import { keepSeries } from "./series.ts";

/** The crimes the police publish reports of, by their name there. */
export const REPORTED: Record<string, string> = {
  extorsion: "Extorsión",
  robo: "Robo",
  secuestro: "Secuestro",
  estafa: "Estafa",
};

/**
 * The reports of one crime in the last months on file and in as many before.
 * They are the months Lugares compares, so that both tell the same trend.
 */
export type Official = {
  crime: string;
  reports: number;
  before: number;
  first: string;
  last: string;
};

async function official(crime: string, place: string): Promise<Official[]> {
  const { months, modalities } = await keepSeries<SeriesIndex>("sidpol.json");
  const file = modalities.find((m) => m.name === REPORTED[crime])?.file;
  if (!file || months.length < 2 * RECENT) return [];
  const { rows } = await keepSeries<Counts>(file);
  const from = months.length - RECENT;
  let reports = 0;
  let before = 0;
  for (const [ubigeo, row] of Object.entries(rows)) {
    if (!inPlace(ubigeo, place)) continue;
    row.forEach((n, month) => {
      if (month >= from) reports += n;
      else if (month >= from - RECENT) before += n;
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
