import { useContext } from "react";

import { useApi, type AttackedDistricts } from "../api.ts";
import { Link } from "../Link.tsx";
import { placeName, PlacesContext } from "../places.ts";
import css from "./Ranked.module.css";

/**
 * Where to watch transport in Lima and Callao. The shares are the ones measured
 * in docs/news.md, "Districts and hours to watch".
 */
export function WatchDistricts() {
  const places = useContext(PlacesContext);
  const { data, error } = useApi<AttackedDistricts>("/companies/districts");

  if (error)
    return (
      <p className="error" role="alert">
        {error}
      </p>
    );
  if (!data) return <p className="empty">Cargando…</p>;
  if (data.districts.length === 0)
    return (
      <p>Las noticias aún no ubican ataques al transporte en un distrito.</p>
    );

  return (
    <>
      <ol className={css.ranked}>
        {data.districts.map((ubigeo) => (
          <li key={ubigeo}>
            <Link
              to={{
                page: "explorar",
                query: {
                  place: ubigeo,
                  target: "transporte",
                  from: data.since,
                  todo: "1",
                },
              }}
            >
              {placeName(places, ubigeo, ubigeo.slice(0, 4))}
            </Link>
          </li>
        ))}
      </ol>
      <p className={css.note}>
        De Lima y Callao, de 7 a 11 de la noche. En 2026, una lista hecha así
        reunió el 60&nbsp;% de los ataques al transporte de la semana siguiente.
        Con ese horario, el 30&nbsp;%.
      </p>
    </>
  );
}
