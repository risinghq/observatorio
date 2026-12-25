import { useContext, useMemo } from "react";

import { useApi, type GroupInfo, type Next } from "../api.ts";
import { CrimePick } from "../explore/CrimePick.tsx";
import { titleParts } from "../explore/title.ts";
import {
  crimeName,
  formatCount,
  formatDay,
  plural,
  shiftName,
  tradeName,
} from "../format.ts";
import { Link } from "../Link.tsx";
import { areaName, placeName, PlacesContext, type Places } from "../places.ts";
import { GoContext, queryString, withFilters, type Query } from "../router.ts";
import { NextMap } from "./NextMap.tsx";
import css from "./NextPage.module.css";

/** The districts where more of the same is likeliest, and how far to trust it. */
export function NextPage({ query }: { query: Query }) {
  const places = useContext(PlacesContext);
  const go = useContext(GoContext);
  // One district leaves nothing to choose, so its province is seen.
  const place = (query.place ?? "").slice(0, 4);
  // The ranking has its own period.
  const filters = { ...query, place, days: "", from: "", to: "", moved: "" };
  const { data, error } = useApi<Next>(`/acts/next${queryString(filters)}`);
  const { data: info } = useApi<GroupInfo>(
    Number(query.group) ? `/groups/${query.group}` : null,
  );
  const named = useMemo(() => data?.places.map((p) => p.ubigeo) ?? [], [data]);
  if (error)
    return (
      <p className="error" role="alert">
        {error}
      </p>
    );
  if (!data) return <p className="empty">Cargando…</p>;

  const about = titleParts(filters, info, null, places)
    .map((p) => p.text)
    .join(", ");
  const acts = (ubigeo: string) => ({
    page: "explorar" as const,
    query: { ...filters, place: ubigeo, days: "365" },
  });
  const change = (values: Query) =>
    go({ page: "donde", query: withFilters(query, values) });
  return (
    <>
      <header className={css.heading}>
        <Link to={{ page: "explorar", query }}>Volver a los hechos</Link>
        <h1>Dónde puede repetirse</h1>
        {about && <p>{about}</p>}
        <p className="muted">
          Los distritos con más hechos en los últimos 12 meses, según la prensa.
          Donde la prensa cuenta poco, el mapa sale claro aunque haya violencia:{" "}
          <Link to={{ page: "cobertura", query: { place: place.slice(0, 2) } }}>
            cuánto cubre la prensa
          </Link>
          . <Trust next={data} />
        </p>
        <CrimePick query={query} change={change} />
      </header>
      {data.places.length === 0 ? (
        <p className="empty">
          Ninguna noticia de los últimos 12 meses da el distrito de un hecho
          así.
        </p>
      ) : (
        <div className={css.columns}>
          <ol className={css.places}>
            {data.places.map((p, at) => (
              <li key={p.ubigeo}>
                <span className={css.number}>{at + 1}</span>
                <div>
                  <Link to={acts(p.ubigeo)}>
                    {districtName(places, p.ubigeo, place)}
                  </Link>
                  <p>
                    {plural(p.acts, "hecho", "hechos")},{" "}
                    {p.recent ? formatCount(p.recent) : "ninguno"} en los
                    últimos 30 días. El último, el {formatDay(p.last)}.
                  </p>
                  <p className="muted">
                    {p.crime &&
                      !query.crime &&
                      `Sobre todo ${crimeName(p.crime.name).toLowerCase()} (${formatCount(p.crime.acts)}). `}
                    {p.group &&
                      !query.group &&
                      `Grupo más señalado: ${p.group.name} (${formatCount(p.group.acts)}). `}
                    {p.shift &&
                      `Más hechos de ${shiftName(p.shift.name).toLowerCase()} (${formatCount(p.shift.acts)}). `}
                    {p.trade &&
                      `Víctima más repetida: ${tradeName(p.trade.name).toLowerCase()} (${formatCount(p.trade.acts)}).`}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          {/* At the scale of the country the numbers of Lima hide each other. */}
          <NextMap
            areas={data.areas}
            marks={place ? named : undefined}
            onPick={(ubigeo) => go(acts(ubigeo))}
          />
        </div>
      )}
      {data.unplaced > 0 && (
        <p className="muted">
          {plural(
            data.unplaced,
            "hecho de esos días no cuenta aquí",
            "hechos de esos días no cuentan aquí",
          )}
          : la noticia no dice el distrito.
        </p>
      )}
    </>
  );
}

/** The name with the places above it, or with its kind when those say nothing. */
function districtName(places: Places, ubigeo: string, within: string): string {
  const name = placeName(places, ubigeo, within);
  return name === places.get(ubigeo) ? areaName(places, ubigeo) : name;
}

/** What a list made this way would have found in the last three months. */
function Trust({ next: { check, districts } }: { next: Next }) {
  if (!check)
    return "Hay pocos hechos para saber cuánto acierta esta lista: tómala solo como un resumen.";
  const of100 = (part: number, whole: number) =>
    Math.round((100 * part) / whole);
  return `En los últimos tres meses, una lista hecha así acertó el distrito de ${of100(check.found, check.acts)} de cada 100 hechos del mes siguiente. Al azar serían ${of100(check.named, districts) || "menos de 1"}.`;
}
