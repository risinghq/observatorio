import { useContext } from "react";

import { formatCount, plural } from "../format.ts";
import { Link } from "../Link.tsx";
import { monthName } from "../map/data.ts";
import { inPlace, placeName, PlacesContext } from "../places.ts";
import { useRising } from "../rising/useRising.ts";
import css from "./Ranked.module.css";

const FIRST = 10;

/** The districts of a place where extortion reports jumped. */
export function Rising({ place }: { place: string }) {
  const places = useContext(PlacesContext);
  const { data, failed } = useRising();

  if (failed)
    return (
      <p className="error" role="alert">
        No se pudieron cargar las denuncias. Recarga la página.
      </p>
    );
  if (!data) return <p className="empty">Cargando…</p>;

  const rising = data.rising.filter(({ ubigeo }) => inPlace(ubigeo, place));
  const left = rising.length - FIRST;
  return (
    <>
      {rising.length === 0 ? (
        <p>Ningún distrito tiene una subida clara.</p>
      ) : (
        <ol className={css.ranked}>
          {rising.slice(0, FIRST).map(({ ubigeo, reports, expected }) => (
            <li key={ubigeo}>
              <Link
                to={{
                  page: "lugares",
                  query: { place: ubigeo, crime: "extorsion" },
                }}
              >
                {placeName(places, ubigeo, place)}
              </Link>
              <span>
                <b>{formatCount(reports)}</b> en vez de{" "}
                {formatCount(Math.round(expected))}
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className={css.note}>
        De {monthName(data.from)} a {monthName(data.to)}, frente a lo normal en
        los 12 meses anteriores. También suben cuando más gente denuncia.{" "}
        <Link to={{ page: "lugares", query: { place, crime: "extorsion" } }}>
          {left > 0
            ? plural(left, "distrito más", "distritos más")
            : "Ver la lista"}
        </Link>
      </p>
    </>
  );
}
