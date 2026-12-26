import type { Database, SQLQueryBindings } from "bun:sqlite";

import { VIOLENT_CRIMES } from "./act-reader.ts";
import { actFilter } from "./acts-query.ts";
import { COMPANIES_SINCE } from "./attacked-companies.ts";

/** The size measured in docs/news.md, "Districts and hours to watch". */
const LISTED = 10;

export type AttackedDistricts = {
  since: string;
  /** Codes, the most attacked first. */
  districts: string[];
};

/**
 * The districts of Lima and Callao with most attacks on transport. A district
 * counts once a day, so an attack stored twice does not lift it.
 */
export function attackedDistricts(db: Database): AttackedDistricts {
  const attacks = actFilter({
    todo: "1",
    from: COMPANIES_SINCE,
    target: "transporte",
  });

  return {
    since: COMPANIES_SINCE,
    districts: db
      .query<{ ubigeo: string }, SQLQueryBindings[]>(
        `SELECT ubigeo FROM acts
         WHERE ${attacks.where} AND outcome = 'ataque' AND dated = 1
         AND crime IN (${VIOLENT_CRIMES}) AND length(ubigeo) = 6
         AND substr(ubigeo, 1, 4) IN ('1501', '0701')
         GROUP BY ubigeo ORDER BY count(DISTINCT date) DESC, ubigeo
         LIMIT ${LISTED}`,
      )
      .all(...attacks.args)
      .map(({ ubigeo }) => ubigeo),
  };
}
