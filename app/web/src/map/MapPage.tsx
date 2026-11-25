import "maplibre-gl/dist/maplibre-gl.css";
import "./map.css";

import type { FeatureCollection } from "geojson";
import {
  Map as MapLibre,
  NavigationControl,
  setWorkerUrl,
  type MapLayerMouseEvent,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import {
  breaks,
  districtFigures,
  formatCount,
  formatRate,
  MIN_REPORTS,
  monthName,
  nationalFigures,
  periods,
  shiftSplit,
  type Counts,
  type Figures,
  type Population,
  type SeriesIndex,
  type ShiftCounts,
  type ShiftIndex,
  type ShiftSplit,
} from "./data.ts";
import { getSeries, Missing } from "./series.ts";

type District = {
  ubigeo: string;
  nombre: string;
  provincia: string;
  departamento: string;
};

type Measure = "rate" | "reports";

type Base = {
  index: SeriesIndex;
  population: Population;
  districts: FeatureCollection;
};

// MapLibre looks for its worker beside its own module, which the bundle
// renames; Vite emits the worker as an asset and this names it.
setWorkerUrl(workerUrl);

const DEFAULT_MODALITY = "Extorsión";
const PERU: [[number, number], [number, number]] = [
  [-81.4, -18.4],
  [-68.6, -0.03],
];
const RAMP = ["#fde8c8", "#fdbb84", "#fc8d59", "#e34a33", "#b30000"];
const NONE = "#f2f2ef";
const FEW = "#d4d4d0";

function value(f: Figures | undefined, measure: Measure): number | null {
  if (!f) return null;
  return measure === "rate" ? f.rate : f.reports;
}

/** Colour for one district: no reports, too few for a rate, or a ramp class. */
function colour(
  v: number | null,
  f: Figures | undefined,
  cuts: number[],
): string {
  if (!f || f.reports === 0) return NONE;
  if (v === null) return FEW;
  let k = 0;
  while (k < cuts.length && v >= cuts[k]!) k++;
  return RAMP[k + RAMP.length - 1 - cuts.length]!;
}

export default function MapPage({ initial }: { initial?: string }) {
  const [base, setBase] = useState<Base | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modality, setModality] = useState(initial ?? DEFAULT_MODALITY);
  const [loaded, setLoaded] = useState<{ file: string; counts: Counts } | null>(
    null,
  );
  const [periodIndex, setPeriodIndex] = useState(0);
  const [measure, setMeasure] = useState<Measure>("rate");
  const [hovered, setHovered] = useState<District | null>(null);
  const [pinned, setPinned] = useState<District | null>(null);

  useEffect(() => {
    Promise.all([
      getSeries<SeriesIndex>("sidpol.json"),
      getSeries<Population>("population.json"),
      getSeries<FeatureCollection>("districts.geojson"),
    ])
      .then(([index, population, districts]) => {
        setBase({ index, population, districts });
        setModality((m) =>
          index.modalities.some((x) => x.name === m)
            ? m
            : (index.modalities[0]?.name ?? ""),
        );
      })
      .catch((e) =>
        e instanceof Missing
          ? setMissing(true)
          : setError(
              "No se pudieron cargar los datos del mapa. Recarga la página.",
            ),
      );
  }, []);

  const file = base?.index.modalities.find((m) => m.name === modality)?.file;
  useEffect(() => {
    if (!file) return;
    getSeries<Counts>(file)
      .then((counts) => setLoaded({ file, counts }))
      .catch(() =>
        setError(`No se pudieron cargar las denuncias de ${modality}.`),
      );
  }, [file, modality]);
  const counts = loaded && loaded.file === file ? loaded.counts : null;

  // The shift split is a complement: without its files the map still works.
  const [shiftIndex, setShiftIndex] = useState<ShiftIndex | null>(null);
  const [shiftLoaded, setShiftLoaded] = useState<{
    file: string;
    counts: ShiftCounts;
  } | null>(null);
  useEffect(() => {
    getSeries<ShiftIndex>("turnos.json")
      .then(setShiftIndex)
      .catch(() => setShiftIndex(null));
  }, []);
  const shiftFile = shiftIndex?.modalities.find(
    (m) => m.name === modality,
  )?.file;
  useEffect(() => {
    if (!shiftFile) return;
    getSeries<ShiftCounts>(shiftFile)
      .then((rows) => setShiftLoaded({ file: shiftFile, counts: rows }))
      .catch(() => setShiftLoaded(null));
  }, [shiftFile]);
  const shiftCounts =
    shiftLoaded && shiftLoaded.file === shiftFile ? shiftLoaded.counts : null;

  const options = useMemo(
    () => (base ? periods(base.index.months) : []),
    [base],
  );
  const period = options[periodIndex];

  const figures = useMemo(
    () =>
      base && counts && period
        ? districtFigures(counts, base.population, base.index.months, period)
        : null,
    [base, counts, period],
  );
  const national = useMemo(
    () =>
      base && figures && period
        ? nationalFigures(figures, base.population, base.index.months, period)
        : null,
    [base, figures, period],
  );
  const cuts = useMemo(() => {
    if (!figures) return [];
    const values: number[] = [];
    for (const f of figures.values()) {
      const v = value(f, measure);
      if (v !== null) values.push(v);
    }
    return breaks(values, RAMP.length);
  }, [figures, measure]);

  if (error) return <p className="error">{error}</p>;
  if (missing) {
    return (
      <>
        <h1>Mapa</h1>
        <p className="empty">
          Los datos del mapa todavía no están cargados. Se publican con la
          próxima actualización de denuncias.
        </p>
      </>
    );
  }
  if (!base || !period) return <p className="empty">Cargando mapa…</p>;

  const shown = pinned ?? hovered;
  const months = base.index.months;
  const split = (ubigeo: string | null) =>
    shiftIndex && shiftCounts ? (
      <Shifts
        index={shiftIndex}
        split={shiftSplit(shiftIndex, shiftCounts, ubigeo, months, period)}
      />
    ) : null;

  return (
    <div className="map-page">
      <div className="map-controls filters">
        <select
          aria-label="Tipo de denuncia"
          value={modality}
          onChange={(e) => setModality(e.target.value)}
        >
          {base.index.modalities.map((m) => (
            <option key={m.file} value={m.name}>
              {m.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Periodo"
          value={periodIndex}
          onChange={(e) => setPeriodIndex(Number(e.target.value))}
        >
          {options.map((p, i) => (
            <option key={p.label} value={i}>
              {p.label}
            </option>
          ))}
        </select>
        <fieldset className="segmented" aria-label="Medida">
          <button
            type="button"
            aria-pressed={measure === "rate"}
            onClick={() => setMeasure("rate")}
          >
            Por 100 mil hab.
          </button>
          <button
            type="button"
            aria-pressed={measure === "reports"}
            onClick={() => setMeasure("reports")}
          >
            Denuncias
          </button>
        </fieldset>
      </div>

      <div className="map-body">
        <aside className="map-panel" aria-live="polite">
          {shown ? (
            <DistrictCard
              district={shown}
              figures={figures?.get(shown.ubigeo)}
              monthly={counts?.rows[shown.ubigeo]}
              months={months}
              from={period.from}
              to={period.to}
              pinned={pinned !== null}
              onClose={() => setPinned(null)}
              shifts={split(shown.ubigeo)}
            />
          ) : (
            <div className="card">
              <h2>Perú</h2>
              <p className="card-sub">
                {modality} · {period.label}
              </p>
              <Numbers figures={national} />
              {split(null)}
              <p className="hint">Toca un distrito para ver su detalle.</p>
            </div>
          )}
          <Legend cuts={cuts} measure={measure} />
        </aside>
        <DistrictMap
          districts={base.districts}
          figures={figures}
          measure={measure}
          cuts={cuts}
          selected={shown?.ubigeo ?? null}
          onHover={setHovered}
          onPick={setPinned}
        />
      </div>

      <p className="map-source">
        Denuncias registradas en la Policía Nacional (SIDPOL, Ministerio del
        Interior), por mes de registro, publicadas en{" "}
        <a href="https://www.datosabiertos.gob.pe/">datosabiertos.gob.pe</a> con
        licencia ODC-BY; una denuncia no es un delito comprobado. Datos hasta{" "}
        {monthName(months.at(-1)!)}.
        {shiftIndex &&
          " Los turnos salen de la capa en línea de SIDPOL, por mes del hecho."}{" "}
        Población: INEI. Límites: IGN. Actualizado el{" "}
        {new Date(base.index.built).toLocaleDateString("es-PE", {
          timeZone: "UTC",
        })}
        .
      </p>
    </div>
  );
}

function Numbers({ figures }: { figures: Figures | null | undefined }) {
  if (!figures) return <p className="card-sub">Cargando…</p>;
  return (
    <dl className="numbers">
      <div>
        <dt>Denuncias</dt>
        <dd>{formatCount(figures.reports)}</dd>
      </div>
      <div>
        <dt>Por 100 mil hab.</dt>
        <dd>{formatRate(figures.rate)}</dd>
      </div>
    </dl>
  );
}

function DistrictCard(props: {
  district: District;
  figures: Figures | undefined;
  monthly: number[] | undefined;
  months: string[];
  from: number;
  to: number;
  pinned: boolean;
  onClose: () => void;
  shifts: ReactNode;
}) {
  const { district, figures } = props;
  const few = figures && figures.reports > 0 && figures.rate === null;
  return (
    <div className="card">
      <div className="card-head">
        <h2>{district.nombre}</h2>
        {props.pinned && (
          <button
            type="button"
            className="close"
            onClick={props.onClose}
            aria-label="Volver a Perú"
          >
            ×
          </button>
        )}
      </div>
      <p className="card-sub">
        {district.provincia}, {district.departamento}
      </p>
      <Numbers figures={figures ?? { reports: 0, rate: null }} />
      {few && (
        <p className="hint">
          Menos de {MIN_REPORTS} denuncias: la tasa no es confiable.
        </p>
      )}
      {props.monthly && (
        <Sparkline
          values={props.monthly}
          months={props.months}
          from={props.from}
          to={props.to}
        />
      )}
      {props.shifts}
    </div>
  );
}

const SHIFT_NAMES: Record<string, string> = {
  madrugada: "Madrugada",
  mañana: "Mañana",
  tarde: "Tarde",
  noche: "Noche",
};

function Shifts({
  index,
  split,
}: {
  index: ShiftIndex;
  split: ShiftSplit | null;
}) {
  const span = `${monthName(index.months[0]!)} – ${monthName(index.months.at(-1)!)}`;
  if (!split) {
    return (
      <p className="hint">
        El reparto por turno solo cubre {span}, fuera de este periodo.
      </p>
    );
  }
  const total = split.counts.reduce((a, b) => a + b, 0);
  const range =
    split.first === split.last
      ? monthName(split.first)
      : `${monthName(split.first)} – ${monthName(split.last)}`;
  return (
    <figure className="shifts">
      <p className="spark-title">
        Por turno del hecho <span>· {range}</span>
      </p>
      {total === 0 ? (
        <p className="hint">Ningún turno llega a 5 denuncias en estos meses.</p>
      ) : (
        <ul>
          {index.shifts.map((shift, k) => {
            const count = split.counts[k] ?? 0;
            const share = Math.round((count / total) * 100);
            return (
              <li key={shift}>
                <span>{SHIFT_NAMES[shift] ?? shift}</span>
                <span className="shift-bar">
                  <i style={{ width: `${share}%` }} />
                </span>
                <span>
                  {share} % ({formatCount(count)})
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <figcaption>
        Capa en línea de SIDPOL ({span}). No cuenta los turnos de un mes con
        menos de 5 denuncias.
      </figcaption>
    </figure>
  );
}

function Sparkline(props: {
  values: number[];
  months: string[];
  from: number;
  to: number;
}) {
  const { values, months, from, to } = props;
  const w = 260;
  const h = 56;
  const max = Math.max(1, ...values);
  const x = (i: number) => (i / Math.max(1, values.length - 1)) * w;
  const y = (v: number) => h - (v / max) * (h - 4) - 2;
  const points = values
    .map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`)
    .join(" ");
  return (
    <figure className="spark">
      <p className="spark-title">
        Denuncias por mes <span>· máx. {formatCount(max)}</span>
      </p>
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Denuncias por mes">
        <rect
          x={x(from)}
          y={0}
          width={Math.max(2, x(to) - x(from))}
          height={h}
          className="spark-band"
        />
        <polyline points={points} />
      </svg>
      <figcaption>
        <span>{monthName(months[0]!)}</span>
        <span>{monthName(months.at(-1)!)}</span>
      </figcaption>
    </figure>
  );
}

function Legend({ cuts, measure }: { cuts: number[]; measure: Measure }) {
  const fmt = measure === "rate" ? formatRate : formatCount;
  const ramp = RAMP.slice(RAMP.length - 1 - cuts.length);
  const rows = ramp.map((c, k) => {
    const lo = k === 0 ? null : cuts[k - 1]!;
    const hi = cuts[k];
    const label =
      lo === null
        ? hi === undefined
          ? "Con denuncias"
          : `Menos de ${fmt(hi)}`
        : hi === undefined
          ? `${fmt(lo)} o más`
          : `${fmt(lo)} a ${fmt(hi)}`;
    return { c, label };
  });
  return (
    <ul className="legend" aria-label="Leyenda">
      {rows.map((r) => (
        <li key={r.c}>
          <i style={{ background: r.c }} />
          {r.label}
        </li>
      ))}
      {measure === "rate" && (
        <li>
          <i style={{ background: FEW }} />
          Menos de {MIN_REPORTS} denuncias
        </li>
      )}
      <li>
        <i style={{ background: NONE }} />
        Sin denuncias
      </li>
    </ul>
  );
}

function DistrictMap(props: {
  districts: FeatureCollection;
  figures: Map<string, Figures> | null;
  measure: Measure;
  cuts: number[];
  selected: string | null;
  onHover: (d: District | null) => void;
  onPick: (d: District | null) => void;
}) {
  const box = useRef<HTMLElement>(null);
  const map = useRef<MapLibre | null>(null);
  const [ready, setReady] = useState(false);
  const handlers = useRef(props);
  useEffect(() => {
    handlers.current = props;
  });

  useEffect(() => {
    const m = new MapLibre({
      container: box.current!,
      style: {
        version: 8,
        sources: {},
        layers: [
          {
            id: "fondo",
            type: "background",
            paint: { "background-color": "#e9edf1" },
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
        paint: { "fill-color": ["coalesce", ["feature-state", "color"], NONE] },
      });
      m.addLayer({
        id: "borde",
        type: "line",
        source: "distritos",
        paint: { "line-color": "#ffffff", "line-width": 0.3 },
      });
      m.addLayer({
        id: "elegido",
        type: "line",
        source: "distritos",
        paint: { "line-color": "#1f2a37", "line-width": 2 },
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

  const { figures, measure, cuts } = props;
  useEffect(() => {
    const m = map.current;
    if (!ready || !m || !figures) return;
    for (const feature of props.districts.features) {
      const ubigeo = String(feature.properties?.ubigeo);
      const f = figures.get(ubigeo);
      m.setFeatureState(
        { source: "distritos", id: ubigeo },
        { color: colour(value(f, measure), f, cuts) },
      );
    }
  }, [ready, figures, measure, cuts, props.districts]);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    m.setFilter("elegido", ["==", ["get", "ubigeo"], props.selected ?? ""]);
  }, [ready, props.selected]);

  return (
    <section ref={box} className="map-canvas" aria-label="Mapa de distritos" />
  );
}
