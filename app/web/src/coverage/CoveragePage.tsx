import { useContext, useEffect, useState } from "react";

import type { Deaths } from "../../../src/news/deaths.ts";
import { useApi } from "../api.ts";
import { formatCount, plural } from "../format.ts";
import { Link } from "../Link.tsx";
import { getSeries, Missing } from "../map/series.ts";
import { PlacesContext } from "../places.ts";
import {
  comparedYears,
  coverageOf,
  coverageWithin,
  ENOUGH,
  type Homicides,
} from "./coverage.ts";
import css from "./CoveragePage.module.css";
import { CoverageTable } from "./CoverageTable.tsx";

/** Where the news tells few of the homicides, so that few cases are not read as calm. */
export function CoveragePage({ place = "" }: { place?: string }) {
  const places = useContext(PlacesContext);
  const { homicides, error: missing } = useHomicides();
  const years = homicides && comparedYears(homicides);
  const { data, error } = useApi<{ deaths: Deaths[] }>(
    years ? `/acts/deaths?year=${years.news}` : null,
  );
  if (missing || error)
    return (
      <p className="error" role="alert">
        {missing ?? error}
      </p>
    );
  if (!homicides || !years || !data) return <p className="empty">Cargando…</p>;

  // The official count goes down to the province, so a department is the
  // smallest place with parts to compare.
  const department = place.slice(0, 2);
  const whole = coverageOf(homicides, data.deaths, department);
  const parts = coverageWithin(homicides, data.deaths, department);
  const unplaced = whole.told - parts.reduce((sum, p) => sum + p.told, 0);
  return (
    <div className={css.page}>
      <header className={css.heading}>
        {department && <Link to={{ page: "cobertura" }}>Todo el Perú</Link>}
        <h1>
          Cuánto cubre la prensa
          {department && `: ${places.get(department) ?? department}`}
        </h1>
        <p>
          {whole.share === null
            ? `Hubo ${plural(whole.official, "homicidio", "homicidios")} en ${years.official}: muy pocos para saber cuánto cubre la prensa.`
            : `Las noticias de ${years.news} cuentan ${formatCount(whole.share)} muertes por cada 100 homicidios oficiales de ${years.official}.`}{" "}
          Donde el número es bajo, pocos hechos en esta web no significan poca
          violencia.
        </p>
        {years.news !== years.official && (
          <p className="muted">
            Son años distintos: el conteo oficial llega a {years.official} y las
            noticias completas empiezan en {years.news}. Si los homicidios
            subieron o bajaron entre los dos, el número también cambia.
          </p>
        )}
      </header>
      <CoverageTable parts={parts} years={years} />
      {parts.some((p) => p.share === null) && (
        <p className="muted">
          «Pocos»: menos de {ENOUGH} homicidios oficiales, que no alcanzan para
          comparar.
        </p>
      )}
      {unplaced > 0 && (
        <p className="muted">
          {plural(unplaced, "muerte", "muertes")} de las noticias sin contar en
          la tabla: no dicen {department ? "la provincia" : "el departamento"}.
        </p>
      )}
      <Sources homicides={homicides} records={!department} />
    </div>
  );
}

function Sources({
  homicides: { sinadef },
  records,
}: {
  homicides: Homicides;
  records: boolean;
}) {
  return (
    <footer className={css.sources}>
      <h2>De dónde salen los números</h2>
      <p>
        <b>Noticias.</b> Muertes en homicidios y sicariatos con día conocido.
        Una matanza contada varias veces cuenta una vez.
      </p>
      <p>
        <b>Oficial.</b> Homicidios del Comité Estadístico Interinstitucional de
        la Criminalidad (CEIC), por el lugar del hecho.
      </p>
      {records && (
        <p>
          <b>Sinadef.</b> Defunciones registradas como homicidio, por el lugar
          donde vivía la víctima. Muchos homicidios no figuran así, sobre todo
          fuera de Lima y La Libertad. Datos hasta el{" "}
          {sinadef.through.split("-").reverse().join("/")}.
        </p>
      )}
    </footer>
  );
}

function useHomicides() {
  const [state, setState] = useState<{
    homicides: Homicides | null;
    error: string | null;
  }>({ homicides: null, error: null });

  useEffect(() => {
    let live = true;
    getSeries<Homicides>("homicides.json")
      .then((homicides) => live && setState({ homicides, error: null }))
      .catch((err: unknown) => {
        const error =
          err instanceof Missing
            ? "Los homicidios oficiales aún no están cargados."
            : "No se pudieron leer los homicidios oficiales. Recarga la página.";
        if (live) setState({ homicides: null, error });
      });
    return () => {
      live = false;
    };
  }, []);

  return state;
}
