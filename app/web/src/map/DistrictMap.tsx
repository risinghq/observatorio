import "maplibre-gl/dist/maplibre-gl.css";

import type { FeatureCollection, Position } from "geojson";
import {
  LngLatBounds,
  Map as MapLibre,
  Marker,
  NavigationControl,
  setWorkerUrl,
  type MapLayerMouseEvent,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useRef, useState } from "react";

import { NONE } from "./data.ts";
import { inPlace } from "../places.ts";
import { useThemeOnScreen } from "../theme.ts";
import css from "./DistrictMap.module.css";
import { painter } from "./paint.ts";
import { spread } from "./spread.ts";

export type District = {
  ubigeo: string;
  nombre: string;
  provincia: string;
  departamento: string;
};

// MapLibre looks for its worker beside its own module, which the bundle
// renames; Vite emits the worker as an asset and this names it.
setWorkerUrl(workerUrl);

const PERU: [[number, number], [number, number]] = [
  [-81.4, -18.4],
  [-68.6, -0.03],
];

/** The box around every district of a place. */
function boundsOf(districts: FeatureCollection, place: string): LngLatBounds {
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

type Props = {
  districts: FeatureCollection;
  /** The colour token of a district. */
  colour: ((ubigeo: string) => string) | null;
  /** The outlined district. */
  selected: string | null;
  /** The code of the place in view, or "" for the country. */
  focus?: string;
  /** Districts numbered from 1 and brought into view, in place of `focus`. */
  marks?: string[];
  onHover: (d: District | null) => void;
  onPick: (d: District | null) => void;
};

/** Peru's districts, each painted by `colour`. A new theme draws them again. */
export default function DistrictMap(props: Props) {
  return <Drawn key={useThemeOnScreen()} {...props} />;
}

function Drawn(props: Props) {
  const box = useRef<HTMLElement>(null);
  const map = useRef<MapLibre | null>(null);
  const paint = useRef<(token: string) => string>(null);
  const [ready, setReady] = useState(false);
  const handlers = useRef(props);
  useEffect(() => {
    handlers.current = props;
  });

  useEffect(() => {
    const inked = painter(box.current!);
    paint.current = inked;
    const m = new MapLibre({
      container: box.current!,
      style: {
        version: 8,
        sources: {},
        layers: [
          {
            id: "fondo",
            type: "background",
            paint: { "background-color": inked("--surface") },
          },
        ],
      },
      bounds: PERU,
      fitBoundsOptions: { padding: 16 },
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
    });
    m.touchZoomRotate.disableRotation();
    m.addControl(new NavigationControl({ showCompass: false }), "top-right");
    m.on("load", () => {
      m.addSource("distritos", {
        type: "geojson",
        data: handlers.current.districts,
        promoteId: "ubigeo",
      });
      m.addLayer({
        id: "relleno",
        type: "fill",
        source: "distritos",
        paint: {
          "fill-color": ["coalesce", ["feature-state", "color"], inked(NONE)],
        },
      });
      m.addLayer({
        id: "borde",
        type: "line",
        source: "distritos",
        paint: {
          "line-color": inked("--line-strong"),
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.1, 8, 0.6],
        },
      });
      m.addLayer({
        id: "elegido",
        type: "line",
        source: "distritos",
        paint: { "line-color": inked("--today"), "line-width": 3 },
        filter: ["==", ["get", "ubigeo"], ""],
      });
      setReady(true);
    });
    const district = (e: MapLayerMouseEvent) =>
      (e.features?.[0]?.properties as District | undefined) ?? null;
    m.on("mousemove", "relleno", (e) => {
      m.getCanvas().style.cursor = "pointer";
      handlers.current.onHover(district(e));
    });
    m.on("mouseleave", "relleno", () => {
      m.getCanvas().style.cursor = "";
      handlers.current.onHover(null);
    });
    m.on("click", (e) => {
      const hit = m.queryRenderedFeatures(e.point, { layers: ["relleno"] })[0];
      handlers.current.onPick(
        (hit?.properties as District | undefined) ?? null,
      );
    });
    // MapLibre sizes its canvas once and then only on window resize; the box
    // settles after the lazy chunk's styles apply and changes with the layout.
    const sizer = new ResizeObserver(() => m.resize());
    sizer.observe(box.current!);
    map.current = m;
    return () => {
      sizer.disconnect();
      m.remove();
    };
  }, []);

  const { districts, colour, focus = "", marks } = props;
  useEffect(() => {
    const m = map.current;
    if (!ready || !m || !colour) return;
    for (const feature of districts.features) {
      const ubigeo = String(feature.properties?.ubigeo);
      m.setFeatureState(
        { source: "distritos", id: ubigeo },
        { color: paint.current!(colour(ubigeo)) },
      );
    }
  }, [ready, colour, districts]);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m || marks) return;
    const bounds = focus ? boundsOf(districts, focus) : PERU;
    m.fitBounds(bounds, { padding: 16, duration: 0 });
  }, [ready, focus, marks, districts]);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m || !marks) return;
    const all = new LngLatBounds();
    const markers = marks.flatMap((ubigeo, at) => {
      const box = boundsOf(districts, ubigeo);
      if (box.isEmpty()) return [];
      all.extend(box);
      const element = document.createElement("span");
      element.className = css.mark!;
      element.textContent = String(at + 1);
      return new Marker({ element }).setLngLat(box.getCenter()).addTo(m);
    });
    // The districts of a city are closer together than their numbers are wide.
    const settle = () => {
      const points = markers.map((k) => m.project(k.getLngLat()));
      spread(points).forEach((move, at) => markers[at]!.setOffset(move));
    };
    m.on("zoom", settle);
    if (!all.isEmpty())
      m.fitBounds(all, { padding: 24, maxZoom: 11, duration: 0 });
    settle();
    return () => {
      m.off("zoom", settle);
      markers.forEach((marker) => marker.remove());
    };
  }, [ready, marks, districts]);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    m.setFilter("elegido", ["==", ["get", "ubigeo"], props.selected ?? ""]);
  }, [ready, props.selected]);

  return (
    <section ref={box} className={css.canvas} aria-label="Mapa de distritos" />
  );
}
