import { useContext, useMemo } from "react";

import { useApi, type Next } from "../api.ts";
import { monthName } from "../map/data.ts";
import { PlaceMap } from "../parts/PlaceMap.tsx";
import { RECENT } from "../rising/rises.ts";
import { useRising, type Rising } from "../rising/useRising.ts";
import { GoContext, type Query } from "../router.ts";
import { PlaceAnswers } from "./PlaceAnswers.tsx";
import css from "./PlacesPage.module.css";

/** Where cases and reports gather, and all that is known of one place. */
export function PlacesPage({ query }: { query: Query }) {
  const go = useContext(GoContext);
  const place = query.place ?? "";
  const ver = query.ver === "denuncias" ? "denuncias" : "";
  // The map shows the neighbours too, so its counts are the whole country's.
  const country = useApi<Next>("/acts/next");
  const police = useRising();

  const press = useMemo(
    () => country.data && new Map(country.data.areas),
    [country.data],
  );
  const reports = useMemo(
    () => police.data && lastReports(police.data),
    [police.data],
  );
  const failed = ver ? police.failed : country.error;
  const months =
    police.data &&
    `, ${monthName(police.data.from)} a ${monthName(police.data.to)}`;

  return (
    <div className={css.page}>
      <div className={ver ? `${css.map} by-police` : css.map}>
        {failed ? (
          <p className="error" role="alert">
            No se pudieron cargar las cifras del mapa. Recarga la página.
          </p>
        ) : (
          <PlaceMap
            key={ver}
            place={place}
            counts={ver ? reports : press}
            caption={
              ver
                ? `Denuncias de extorsión${months ?? ""}`
                : "Casos en las noticias, últimos 6 meses"
            }
            onPick={(ubigeo) =>
              go({ page: "lugares", query: { place: ubigeo, ver } })
            }
          />
        )}
      </div>
      <PlaceAnswers key={place} place={place} ver={ver} police={police} />
    </div>
  );
}

/** The reports of each district in the last months on file. */
const lastReports = ({ rows }: Rising): Map<string, number> =>
  new Map(
    Object.entries(rows).map(([ubigeo, row]) => [
      ubigeo,
      row.slice(-RECENT).reduce((a, b) => a + b, 0),
    ]),
  );
