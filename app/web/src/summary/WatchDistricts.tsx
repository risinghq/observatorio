import { useContext } from "react";

import { useApi, type AttackedDistricts } from "../api.ts";
import { Link } from "../Link.tsx";
import { placeName, PlacesContext } from "../places.ts";

/**
 * Where to watch transport in Lima and Callao. The shares are the ones measured
 * in docs/news.md, "Districts and hours to watch".
 */
export function WatchDistricts() {
  const places = useContext(PlacesContext);
  const { data, error } = useApi<AttackedDistricts>("/companies/districts");

  return (
    <section>
      <h2>Dónde vigilar el transporte en Lima y Callao</h2>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : !data ? (
        <p>Cargando…</p>
      ) : data.districts.length === 0 ? (
        <p>Las noticias aún no ubican ataques al transporte en un distrito.</p>
      ) : (
        <>
          <p>
            De 7 a 11 de la noche, empezando por los distritos con más ataques:{" "}
            {data.districts.map((ubigeo, i) => (
              <span key={ubigeo}>
                {i > 0 && ", "}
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
              </span>
            ))}
            .
          </p>
          <p className="muted">
            En 2026, una lista de 10 distritos hecha así reunió el 60&nbsp;% de
            los ataques al transporte de la semana siguiente. Con ese horario,
            el 30&nbsp;%. Solo cuenta los ataques que salen en las noticias.
          </p>
        </>
      )}
    </section>
  );
}
