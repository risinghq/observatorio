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

import { plural } from "../format.ts";
import { breaks, rampColour } from "../map/data.ts";
import type { District } from "../map/DistrictMap.tsx";
import { getSeries } from "../map/series.ts";
import { areaName, PlacesContext } from "../places.ts";
import { HeatLegend } from "./HeatLegend.tsx";
import css from "./NextMap.module.css";

const DistrictMap = lazy(() => import("../map/DistrictMap.tsx"));

let outlines: Promise<FeatureCollection> | undefined;
/** 2.8 MB that never changes while the app is open. */
const loadOutlines = () =>
  (outlines ??= getSeries<FeatureCollection>("districts.geojson").catch(
    (err) => {
      outlines = undefined;
      throw err;
    },
  ));

/** Every district by its acts, to see which lie together. */
export function NextMap({
  areas,
  marks,
  onPick,
}: {
  areas: [ubigeo: string, acts: number][];
  /** The districts of the list, numbered as there. */
  marks?: string[];
  onPick: (ubigeo: string) => void;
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

  const acts = useMemo(() => new Map(areas), [areas]);
  const cuts = useMemo(() => breaks([...acts.values()]), [acts]);
  const colour = useCallback(
    (ubigeo: string) => rampColour(acts.get(ubigeo) ?? 0, cuts),
    [acts, cuts],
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
              marks={marks}
              onHover={setHovered}
              onPick={(d) => d && acts.has(d.ubigeo) && onPick(d.ubigeo)}
            />
          </Suspense>
        ) : (
          <p className="muted">Cargando el mapa</p>
        )}
      </div>
      <figcaption>
        <p>
          {hovered
            ? `${areaName(places, hovered.ubigeo)}: ${plural(acts.get(hovered.ubigeo) ?? 0, "hecho", "hechos")}`
            : "Hechos en 12 meses, por distrito"}
        </p>
        <HeatLegend cuts={cuts} />
      </figcaption>
    </figure>
  );
}
