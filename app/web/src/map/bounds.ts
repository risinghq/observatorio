import type { FeatureCollection, Position } from "geojson";
import { LngLatBounds } from "maplibre-gl";

import { inPlace } from "../places.ts";

/** The box around every district of a place. */
export function boundsOf(
  districts: FeatureCollection,
  place: string,
): LngLatBounds {
  const box = new LngLatBounds();
  const visit = (
    shape: Position | Position[] | Position[][] | Position[][][],
  ) =>
    typeof shape[0] === "number"
      ? box.extend(shape as [number, number])
      : (shape as Position[]).forEach(visit);
  for (const { geometry, properties } of districts.features)
    if (
      inPlace(String(properties?.ubigeo), place) &&
      (geometry.type === "Polygon" || geometry.type === "MultiPolygon")
    )
      visit(geometry.coordinates);
  return box;
}
