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

import { formatCount } from "../format.ts";
import { breaks, rampColour } from "../map/data.ts";
import type { District } from "../map/DistrictMap.tsx";
import { HeatLegend } from "../map/HeatLegend.tsx";
import type { Label } from "../map/labels.ts";
import { keepSeries } from "../map/series.ts";
import {
  areaName,
  inPlace,
  isDistrict,
  placeInView,
  PlacesContext,
} from "../places.ts";
import css from "./PlaceMap.module.css";

const DistrictMap = lazy(() => import("../map/DistrictMap.tsx"));

/** The districts of a place and those around it, each by its count. */
export function PlaceMap({
  place,
  counts,
  caption,
  onPick,
}: {
  place: string;
  /** Null while they load. The districts left out count zero. */
  counts: Map<string, number> | null;
  /** What is counted, and since when. */
  caption: string;
  onPick: (ubigeo: string) => void;
}) {
  const places = useContext(PlacesContext);
  const [districts, setDistricts] = useState<FeatureCollection | null>(null);
  const [failed, setFailed] = useState(false);
  const [hovered, setHovered] = useState<District | null>(null);

  useEffect(() => {
    let live = true;
    keepSeries<FeatureCollection>("districts.geojson")
      .then((loaded) => live && setDistricts(loaded))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);

  const cuts = useMemo(
    () => breaks(countsInView(counts, place)),
    [counts, place],
  );
  const colour = useCallback(
    (ubigeo: string) => rampColour(counts?.get(ubigeo) ?? 0, cuts),
    [counts, cuts],
  );
  const labels = useMemo(
    (): Label[] =>
      [...(counts ?? [])]
        .filter(([, n]) => n > 0)
        .sort((a, b) => b[1] - a[1])
        .map(([ubigeo, n]) => ({
          ubigeo,
          name: places.get(ubigeo) ?? "",
          figure: formatCount(n),
        })),
    [counts, places],
  );

  if (failed)
    return (
      <p className="error" role="alert">
        No se pudo cargar el mapa. Recarga la página.
      </p>
    );
  return (
    <figure className={css.figure}>
      <div className={css.map}>
        {districts && counts ? (
          <Suspense>
            <DistrictMap
              districts={districts}
              colour={colour}
              selected={isDistrict(place) ? place : (hovered?.ubigeo ?? null)}
              focus={place}
              labels={labels}
              onHover={setHovered}
              onPick={(d) => d && onPick(d.ubigeo)}
            />
          </Suspense>
        ) : (
          <p className="muted">Cargando el mapa…</p>
        )}
      </div>
      <figcaption>
        <p>
          {hovered
            ? `${areaName(places, hovered.ubigeo)}: ${formatCount(counts?.get(hovered.ubigeo) ?? 0)}`
            : caption}
        </p>
        <HeatLegend cuts={cuts} />
      </figcaption>
    </figure>
  );
}

/** The colours tell apart the districts in view, not those of the country. */
const countsInView = (counts: Map<string, number> | null, place: string) =>
  [...(counts ?? [])]
    .filter(([ubigeo]) => inPlace(ubigeo, placeInView(place)))
    .map(([, n]) => n);
