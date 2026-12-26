import { useEffect, useState } from "react";

import type { ShiftCounts, ShiftIndex } from "../map/data.ts";
import { REPORTED } from "../map/official.ts";
import { keepSeries, Missing } from "../map/series.ts";
import { inPlace } from "../places.ts";

/** Extortion reports of a place by part of the day, over the months on file. */
export type PoliceShifts = { from: string; to: string; counts: number[] };

async function load(place: string): Promise<PoliceShifts> {
  const { months, shifts, modalities } =
    await keepSeries<ShiftIndex>("turnos.json");
  const file = modalities.find((m) => m.name === REPORTED.extorsion)?.file;
  if (!file) throw new Missing("turnos");
  const { rows } = await keepSeries<ShiftCounts>(file);

  const counts = shifts.map(() => 0);
  for (const [ubigeo, byMonth] of Object.entries(rows)) {
    if (!inPlace(ubigeo, place)) continue;
    for (const month of byMonth) month.forEach((n, at) => (counts[at]! += n));
  }
  return { from: months[0]!, to: months.at(-1)!, counts };
}

/** Null until they load, and for good where the file is not built. */
export function usePoliceShifts(place: string): PoliceShifts | null {
  const [data, setData] = useState<PoliceShifts | null>(null);
  useEffect(() => {
    let live = true;
    load(place)
      .then((loaded) => live && setData(loaded))
      .catch(() => live && setData(null));
    return () => {
      live = false;
    };
  }, [place]);
  return data;
}
