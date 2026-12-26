import "maplibre-gl/dist/maplibre-gl.css";

import type { FeatureCollection } from "geojson";
import {
  Map as MapLibre,
  NavigationControl,
  setWorkerUrl,
  type MapLayerMouseEvent,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useRef, useState } from "react";

import { isDistrict } from "../places.ts";
import { useThemeOnScreen } from "../theme.ts";
import { boundsOf } from "./bounds.ts";
import { NONE } from "./data.ts";
import css from "./DistrictMap.module.css";
import { drawLabels, type Label } from "./labels.ts";
import { painter } from "./paint.ts";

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

type Props = {
  districts: FeatureCollection;
  /** The colour token of a district. */
  colour: ((ubigeo: string) => string) | null;
  /** The outlined district. */
  selected: string | null;
  /** The code of the place in view, or "" for the country. */
  focus?: string;
  /** Names to write on the map, the most important first. */
  labels?: Label[];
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

  const { districts, colour, focus = "", labels } = props;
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
    if (!ready || !m) return;
    const found = focus ? boundsOf(districts, focus) : null;
    const { clientWidth, clientHeight } = m.getContainer();
    // A district is seen among its neighbours.
    const padding = isDistrict(focus)
      ? Math.min(clientWidth, clientHeight) / 4
      : 16;
    m.fitBounds(found && !found.isEmpty() ? found : PERU, {
      padding,
      duration: 0,
    });
  }, [ready, focus, districts]);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m || !labels) return;
    return drawLabels(m, districts, labels);
  }, [ready, labels, districts]);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    m.setFilter("elegido", ["==", ["get", "ubigeo"], props.selected ?? ""]);
  }, [ready, props.selected]);

  return (
    <section ref={box} className={css.canvas} aria-label="Mapa de distritos" />
  );
}
