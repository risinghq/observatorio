import type { FeatureCollection } from "geojson";
import {
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import type { Count } from "../api.ts";
import { plural } from "../format.ts";
import { rampColour } from "../map/data.ts";
import type { District } from "../map/DistrictMap.tsx";
import { getSeries } from "../map/series.ts";
import { HeatLegend } from "../next/HeatLegend.tsx";
import { areaName, PlacesContext } from "../places.ts";
import { GoContext, type Place } from "../router.ts";
import css from "./GroupMap.module.css";

/** Where each darker colour starts: a few districts hold most of the cases. */
const CUTS = [2, 5, 10, 20];

const DistrictMap = lazy(() => import("../map/DistrictMap.tsx"));

/** The group's cases by district. The list beside it says the same in words. */
export function GroupMap({
  counts,
  focus,
  to,
}: {
  counts: Count[];
  /** The place in view, "" for the country. */
  focus: string;
  /** The cases of one district. */
  to: (ubigeo: string) => Place;
}) {
  const places = useContext(PlacesContext);
  const go = useContext(GoContext);
  const [districts, setDistricts] = useState<FeatureCollection | null>(null);
  const [failed, setFailed] = useState(false);
  const [hovered, setHovered] = useState<District | null>(null);
  useEffect(() => {
    getSeries<FeatureCollection>("districts.geojson")
      .then(setDistricts)
      .catch(() => setFailed(true));
  }, []);

  const cases = useMemo(() => new Map(counts), [counts]);
  const cuts = useMemo(() => {
    const most = Math.max(...cases.values());
    return CUTS.filter((cut) => cut <= most);
  }, [cases]);
  const colour = useCallback(
    (ubigeo: string) => rampColour(cases.get(ubigeo) ?? 0, cuts),
    [cases, cuts],
  );

  if (failed)
    return (
      <p className="empty">No se pudo cargar el mapa. Recarga la página.</p>
    );
  return (
    <figure className={css.figure}>
      <div className={css.map}>
        {districts ? (
          <Suspense>
            <DistrictMap
              districts={districts}
              colour={colour}
              selected={hovered?.ubigeo ?? null}
              focus={focus}
              onHover={setHovered}
              onPick={(d) => d && cases.has(d.ubigeo) && go(to(d.ubigeo))}
            />
          </Suspense>
        ) : (
          <p className="muted">Cargando el mapa…</p>
        )}
      </div>
      <figcaption>
        <p>
          {hovered
            ? `${areaName(places, hovered.ubigeo)}: ${plural(cases.get(hovered.ubigeo) ?? 0, "caso", "casos")}`
            : "Casos por distrito"}
        </p>
        <HeatLegend cuts={cuts} />
      </figcaption>
    </figure>
  );
}
