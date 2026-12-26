import type { FeatureCollection } from "geojson";
import { Marker, type LngLat, type Map as MapLibre } from "maplibre-gl";

import { boundsOf } from "./bounds.ts";
import css from "./DistrictMap.module.css";

/** A name written on a district, over its figure. */
export type Label = { ubigeo: string; name: string; figure: string };

/** More names than this never fit, and measuring each one costs time. */
const MOST = 80;
const GAP = 4;

/**
 * Writes the names that fit whole on the map. Where two would touch only the
 * first of the list stays, so a closer look shows more. Returns how to remove
 * them.
 */
export function drawLabels(
  map: MapLibre,
  districts: FeatureCollection,
  labels: Label[],
): () => void {
  const placed = labels.flatMap((label) => {
    const box = boundsOf(districts, label.ubigeo);
    return box.isEmpty() ? [] : [{ label, at: box.getCenter() }];
  });
  let shown: Marker[] = [];

  const clear = () => {
    shown.forEach((marker) => marker.remove());
    shown = [];
  };
  const settle = () => {
    clear();
    const view = map.getBounds();
    const frame = map.getContainer().getBoundingClientRect();
    const taken: DOMRect[] = [];
    for (const { label, at } of placed
      .filter((one) => view.contains(one.at))
      .slice(0, MOST)) {
      const marker = write(label, at).addTo(map);
      const box = marker.getElement().getBoundingClientRect();
      if (!fits(box, frame) || taken.some((other) => touch(box, other))) {
        marker.remove();
        continue;
      }
      taken.push(box);
      shown.push(marker);
    }
  };

  settle();
  map.on("moveend", settle);
  map.on("resize", settle);
  return () => {
    map.off("moveend", settle);
    map.off("resize", settle);
    clear();
  };
}

function write({ name, figure }: Label, at: LngLat): Marker {
  const element = document.createElement("div");
  const count = document.createElement("b");
  element.className = css.label!;
  count.textContent = figure;
  element.append(name, count);

  const marker = new Marker({ element }).setLngLat(at);
  // The list beside the map says the same, with links.
  element.setAttribute("aria-hidden", "true");
  return marker;
}

const fits = (box: DOMRect, frame: DOMRect): boolean =>
  box.left >= frame.left &&
  box.right <= frame.right &&
  box.top >= frame.top &&
  box.bottom <= frame.bottom;

const touch = (a: DOMRect, b: DOMRect): boolean =>
  a.left < b.right + GAP &&
  b.left < a.right + GAP &&
  a.top < b.bottom + GAP &&
  b.top < a.bottom + GAP;
