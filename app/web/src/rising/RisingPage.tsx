import { useContext, useEffect, useState } from "react";

import { formatCount } from "../format.ts";
import { Link } from "../Link.tsx";
import { monthName, type Counts, type SeriesIndex } from "../map/data.ts";
import { REPORTED } from "../map/official.ts";
import { getSeries, Missing } from "../map/series.ts";
import { placeName, PlacesContext } from "../places.ts";
import type { Query } from "../router.ts";
import {
  pastRecord,
  RECENT,
  rises,
  type Record12,
  type Rise,
} from "./rises.ts";
import css from "./RisingPage.module.css";

type Rising = { rising: Rise[]; record: Record12; from: string; to: string };

async function loadRising(): Promise<Rising> {
  const { months, modalities } = await getSeries<SeriesIndex>("sidpol.json");
  const file = modalities.find((m) => m.name === REPORTED.extorsion)?.file;
  if (!file) throw new Missing("extorsion");
  const counts = await getSeries<Counts>(file);
  return {
    rising: rises(counts, months.length),
    record: pastRecord(counts, months.length),
    from: months.at(-RECENT)!,
    to: months.at(-1)!,
  };
}

/** The districts where extortion reports jumped, and how often a jump lasts. */
export function RisingPage({ query }: { query: Query }) {
  const places = useContext(PlacesContext);
  const { place = "" } = query;
  const [data, setData] = useState<Rising | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    loadRising()
      .then((loaded) => live && setData(loaded))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);

  if (failed)
    return (
      <p className="error" role="alert">
        No se pudieron cargar las denuncias. Recarga la página.
      </p>
    );
  if (!data) return <p className="empty">Cargando…</p>;

  const shown = data.rising.filter((r) => r.ubigeo.startsWith(place));
  return (
    <div className={css.page}>
      <header className={css.heading}>
        <h1>Distritos donde sube la extorsión</h1>
        {place && <p>{placeName(places, place)}</p>}
        <p className="muted">
          Distritos con muchas más denuncias que las esperadas, de{" "}
          {monthName(data.from)} a {monthName(data.to)}. Lo esperado sale de las
          denuncias del distrito en los 12 meses anteriores y del cambio en todo
          el país. <Trust record={data.record} />
        </p>
      </header>
      {shown.length === 0 ? (
        <p>Ningún distrito tiene una subida clara en estos meses.</p>
      ) : (
        <ul className={css.list}>
          {shown.map((rise) => (
            <li key={rise.ubigeo}>
              <Link
                to={{
                  page: "explorar",
                  query: {
                    place: rise.ubigeo,
                    crime: "extorsion",
                    days: "180",
                  },
                }}
              >
                {placeName(places, rise.ubigeo)}
              </Link>
              <p>
                {formatCount(rise.reports)} denuncias. Se esperaban{" "}
                {formatCount(Math.round(rise.expected))}.
              </p>
              <p className="muted">
                {rise.months === 1
                  ? "Es nuevo en la lista."
                  : `Lleva ${rise.months} meses seguidos en la lista.`}
              </p>
            </li>
          ))}
        </ul>
      )}
      <p className="muted">
        Una subida de denuncias puede venir de más extorsiones o de más gente
        que denuncia. Revisa los hechos de cada distrito antes de decidir.
      </p>
    </div>
  );
}

/** How often an alert was right, beside districts without one. */
function Trust({ record }: { record: Record12 }) {
  if (!record.alerts || !record.others) return null;
  const of100 = (part: number, whole: number) =>
    Math.round((100 * part) / whole);
  return `En el último año medido, ${of100(record.held, record.alerts)} de cada 100 avisos seguían altos tres meses después. Entre los distritos sin aviso fueron ${of100(record.othersHeld, record.others)} de cada 100.`;
}
