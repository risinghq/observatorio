import type { FeatureCollection } from "geojson";
import {
  lazy,
  Suspense,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import type { Count } from "../api.ts";
import { plural } from "../format.ts";
import { placeName, PlacesContext } from "../places.ts";
import { breaks, NONE, RAMP, rampColour } from "./data.ts";
import type { District } from "./DistrictMap.tsx";
import { Ramp } from "./Ramp.tsx";
import { getSeries } from "./series.ts";

const DistrictMap = lazy(() => import("./DistrictMap.tsx"));

const OUTSIDE = "#dfe3e8";
const LEVELS: Record<number, string> = {
  2: "departamento",
  4: "provincia",
  6: "distrito",
};

let outlines: Promise<FeatureCollection> | undefined;
/** 2.8 MB that never changes while the app is open. */
const loadOutlines = () =>
  (outlines ??= getSeries<FeatureCollection>("districts.geojson").catch(
    (err) => {
      outlines = undefined;
      throw err;
    },
  ));

/**
 * Acts on the map, one level below the place in view: departments, then
 * provinces, then districts. Many stories name no smaller place than those.
 */
export function CountMap({
  counts,
  total,
  place,
  onPick,
}: {
  counts: Count[] | null;
  /** The acts behind `counts`, with those whose place nobody states. */
  total: number;
  place: string;
  onPick: (place: string) => void;
}) {
  const places = useContext(PlacesContext);
  const [districts, setDistricts] = useState<FeatureCollection | null>(null);
  const [failed, setFailed] = useState(false);
  const [hovered, setHovered] = useState<District | null>(null);
  useEffect(() => {
    loadOutlines()
      .then(setDistricts)
      .catch(() => setFailed(true));
  }, []);

  const inView = place.slice(0, 4);
  const digits = inView.length + 2;
  const areas = useMemo(() => {
    const sums = new Map<string, number>();
    for (const [code, n] of counts ?? []) {
      if (code.length < digits || !code.startsWith(inView)) continue;
      const area = code.slice(0, digits);
      sums.set(area, (sums.get(area) ?? 0) + n);
    }
    return sums;
  }, [counts, digits, inView]);
  const cuts = useMemo(() => breaks([...areas.values()], RAMP.length), [areas]);
  const colour = useMemo(
    () =>
      counts &&
      ((ubigeo: string) =>
        ubigeo.startsWith(inView)
          ? rampColour(areas.get(ubigeo.slice(0, digits)) ?? 0, cuts)
          : OUTSIDE),
    [counts, areas, cuts, digits, inView],
  );

  if (failed)
    return (
      <p className="empty">No se pudo cargar el mapa. Recarga la página.</p>
    );

  const area = hovered?.ubigeo.startsWith(inView)
    ? hovered.ubigeo.slice(0, digits)
    : null;
  const placed = [...areas.values()].reduce((a, b) => a + b, 0);
  const unplaced = total - placed;
  return (
    <figure className="count-map">
      {districts ? (
        <Suspense fallback={<div className="map-canvas" />}>
          <DistrictMap
            districts={districts}
            colour={colour}
            selected={place.length === 6 ? place : null}
            focus={inView}
            onHover={setHovered}
            onPick={(d) =>
              onPick(
                d?.ubigeo.slice(0, d.ubigeo.startsWith(inView) ? digits : 2) ??
                  "",
              )
            }
          />
        </Suspense>
      ) : (
        <div className="map-canvas" />
      )}
      <figcaption>
        <p className="count-map-area">
          {area
            ? `${placeName(places, area)}: ${plural(areas.get(area) ?? 0, "hecho", "hechos")}`
            : `Toca ${digits === 4 ? "una" : "un"} ${LEVELS[digits]} para filtrar.`}
        </p>
        <ul className="legend" aria-label="Hechos por color">
          <Ramp cuts={cuts} format={String} first="1" />
          <li>
            <i style={{ background: NONE }} />
            Ninguno
          </li>
        </ul>
        {counts && unplaced > 0 && (
          <p className="muted">
            {plural(
              unplaced,
              "hecho no está en el mapa",
              "hechos no están en el mapa",
            )}
            : la noticia no dice el {LEVELS[digits]}.
          </p>
        )}
      </figcaption>
    </figure>
  );
}
