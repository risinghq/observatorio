import type { FeatureCollection } from "geojson";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";

import { NONE, RAMP } from "../map/data.ts";
import { getSeries } from "../map/series.ts";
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

const ignore = () => {};

/** The districts of the list, with its numbers, to see which lie together. */
export function NextMap({
  named,
  onPick,
}: {
  named: string[];
  onPick: (ubigeo: string) => void;
}) {
  const [districts, setDistricts] = useState<FeatureCollection | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    loadOutlines()
      .then(setDistricts)
      .catch(() => setFailed(true));
  }, []);
  const colour = useCallback(
    (ubigeo: string) => (named.includes(ubigeo) ? RAMP[2]! : NONE),
    [named],
  );
  if (failed)
    return (
      <p className="empty">No se pudo cargar el mapa. Recarga la página.</p>
    );
  return (
    <div className={css.map}>
      {districts ? (
        <Suspense>
          <DistrictMap
            districts={districts}
            colour={colour}
            selected={null}
            marks={named}
            onHover={ignore}
            onPick={(d) => d && named.includes(d.ubigeo) && onPick(d.ubigeo)}
          />
        </Suspense>
      ) : (
        <p className="muted">Cargando el mapa</p>
      )}
    </div>
  );
}
