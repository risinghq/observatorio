import { useEffect, useState } from "react";

import type { Counts, SeriesIndex } from "../map/data.ts";
import { REPORTED } from "../map/official.ts";
import { keepSeries, Missing } from "../map/series.ts";
import {
  pastRecord,
  RECENT,
  rises,
  type Record12,
  type Rise,
} from "./rises.ts";

/** The rises of the last months in the file, from `from` to `to`. */
export type Rising = {
  rising: Rise[];
  record: Record12;
  from: string;
  to: string;
  /** Every month on file, and the reports of each district in them. */
  months: string[];
  rows: Counts["rows"];
};

async function loadRising(): Promise<Rising> {
  const { months, modalities } = await keepSeries<SeriesIndex>("sidpol.json");
  const file = modalities.find((m) => m.name === REPORTED.extorsion)?.file;
  if (!file) throw new Missing("extorsion");
  const counts = await keepSeries<Counts>(file);
  return {
    rising: rises(counts, months.length),
    record: pastRecord(counts, months.length),
    from: months.at(-RECENT)!,
    to: months.at(-1)!,
    months,
    rows: counts.rows,
  };
}

/** The rises of extortion reports. `data` is null until they load. */
export function useRising(): { data: Rising | null; failed: boolean } {
  const [data, setData] = useState<Rising | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    loadRising()
      .then((loaded) => live && setData(loaded))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);

  return { data, failed };
}
