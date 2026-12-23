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
import {
  areaCounts,
  placeInView,
  placeName,
  PlacesContext,
} from "../places.ts";
import css from "./CountMap.module.css";
import { breaks, RAMP, rampColour } from "./data.ts";
import type { District } from "./DistrictMap.tsx";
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

  const inView = placeInView(place);
  const digits = inView.length + 2;
  const areas = useMemo(
    () => new Map(areaCounts(counts ?? [], place)),
    [counts, place],
  );
  const colour = useMemo(() => {
    if (!counts) return null;
    const cuts = breaks([...areas.values()], RAMP.length);
    return (ubigeo: string) =>
      ubigeo.startsWith(inView)
        ? rampColour(areas.get(ubigeo.slice(0, digits)) ?? 0, cuts)
        : OUTSIDE;
  }, [counts, areas, digits, inView]);

  if (failed)
    return (
      <p className="empty">No se pudo cargar el mapa. Recarga la página.</p>
    );

  const area = hovered?.ubigeo.startsWith(inView)
    ? hovered.ubigeo.slice(0, digits)
    : null;
  const unplaced = total - [...areas.values()].reduce((a, b) => a + b, 0);
  return (
    <figure className={css.map}>
      <div className={css.frame}>
        {!districts && <p className="muted">Cargando el mapa</p>}
        {districts && (
          <Suspense>
            <DistrictMap
              districts={districts}
              colour={colour}
              selected={place.length === 6 ? place : null}
              focus={inView}
              faint={digits < 6}
              onHover={setHovered}
              onPick={(d) =>
                onPick(
                  d?.ubigeo.slice(
                    0,
                    d.ubigeo.startsWith(inView) ? digits : 2,
                  ) ?? "",
                )
              }
            />
          </Suspense>
        )}
      </div>
      <figcaption className={css.caption}>
        <p>
          {area
            ? `${placeName(places, area, area)}: ${plural(areas.get(area) ?? 0, "hecho", "hechos")}`
            : `Toca ${digits === 4 ? "una" : "un"} ${LEVELS[digits]}`}
        </p>
        <p className={css.scale}>
          Menos
          {RAMP.map((c) => (
            <i key={c} style={{ background: c }} />
          ))}
          Más
        </p>
        {counts && unplaced > 0 && (
          <p className="muted">
            {plural(
              unplaced,
              "hecho no está en el mapa",
              "hechos no están en el mapa",
            )}
            : la noticia no dice {digits === 4 ? "la" : "el"} {LEVELS[digits]}.
          </p>
        )}
      </figcaption>
    </figure>
  );
}
