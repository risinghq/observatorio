import { useContext } from "react";

import { useApi, type AttackedCompanies } from "../api.ts";
import { Field } from "../Field.tsx";
import { formatCount, formatDay, plural } from "../format.ts";
import { Link } from "../Link.tsx";
import { monthName } from "../map/data.ts";
import { dayAgo } from "../period.ts";
import { placeName, PlacesContext } from "../places.ts";
import { useRising } from "../rising/useRising.ts";
import { GoContext, queryString, type Query } from "../router.ts";
import css from "./SummaryPage.module.css";
import { WatchDistricts } from "./WatchDistricts.tsx";
import { WatchTimes } from "./WatchTimes.tsx";

/** With both lists full, every section still fits on one printed page. */
const COMPANIES_SHOWN = 8;
const DISTRICTS_SHOWN = 10;

/** One page to read or print: where extortion rises and which companies were hit. */
export function SummaryPage({ query }: { query: Query }) {
  const places = useContext(PlacesContext);
  const go = useContext(GoContext);
  const { place = "" } = query;
  const departments = [...places]
    .filter(([code]) => code.length === 2)
    .sort(([, a], [, b]) => a.localeCompare(b, "es"));

  return (
    <div className={css.page}>
      <div className={css.actions}>
        <Field label="Lugar">
          <select
            value={place}
            onChange={(event) =>
              go({ page: "resumen", query: { place: event.target.value } })
            }
          >
            <option value="">Todo el país</option>
            {place.length > 2 && (
              <option value={place}>{placeName(places, place)}</option>
            )}
            {departments.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </Field>
        <button
          type="button"
          className="primary"
          onClick={() => window.print()}
        >
          Imprimir
        </button>
      </div>
      <article className={css.sheet}>
        <header>
          <h1>Resumen semanal de extorsión</h1>
          <p>
            {place ? placeName(places, place) : "Todo el país"},{" "}
            {formatDay(dayAgo(0))}
          </p>
        </header>
        <Districts place={place} />
        <Companies place={place} />
        {["", "07", "15"].includes(place.slice(0, 2)) && <WatchDistricts />}
        <WatchTimes />
      </article>
    </div>
  );
}

function Districts({ place }: { place: string }) {
  const places = useContext(PlacesContext);
  const { data, failed } = useRising();
  const shown = data?.rising.filter((r) => r.ubigeo.startsWith(place)) ?? [];
  const left = shown.length - DISTRICTS_SHOWN;

  return (
    <section>
      <h2>Distritos donde suben las denuncias</h2>
      {failed ? (
        <p className="error" role="alert">
          No se pudieron cargar las denuncias. Recarga la página.
        </p>
      ) : !data ? (
        <p>Cargando…</p>
      ) : (
        <>
          {shown.length === 0 ? (
            <p>Ningún distrito tiene una subida clara.</p>
          ) : (
            <ul>
              {shown.slice(0, DISTRICTS_SHOWN).map((rise) => (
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
                    {placeName(places, rise.ubigeo, place)}
                  </Link>
                  : {formatCount(rise.reports)} denuncias, se esperaban{" "}
                  {formatCount(Math.round(rise.expected))}.{" "}
                  {rise.months === 1
                    ? "Nuevo en la lista."
                    : `${rise.months} meses seguidos.`}
                </li>
              ))}
            </ul>
          )}
          {left > 0 && (
            <p>
              <Link to={{ page: "alzas", query: { place } }}>
                {plural(left, "distrito más", "distritos más")}
              </Link>
            </p>
          )}
          <p className="muted">
            Denuncias policiales de {monthName(data.from)} a{" "}
            {monthName(data.to)}, frente a los 12 meses anteriores. También
            suben cuando más gente denuncia.
          </p>
        </>
      )}
    </section>
  );
}

function Companies({ place }: { place: string }) {
  const places = useContext(PlacesContext);
  const { data, error } = useApi<AttackedCompanies>(
    `/companies${queryString({ place, days: "30" })}`,
  );
  const companies = data?.companies ?? [];
  const left = companies.length - COMPANIES_SHOWN;

  return (
    <section>
      <h2>Empresas de transporte atacadas</h2>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : !data ? (
        <p>Cargando…</p>
      ) : (
        <>
          {companies.length === 0 ? (
            <p>Ninguna noticia del periodo nombra a una empresa atacada.</p>
          ) : (
            <ul>
              {companies.slice(0, COMPANIES_SHOWN).map((company) => (
                <li key={company.name}>
                  <Link
                    to={{
                      page: "explorar",
                      query: { company: company.name, from: data.since },
                    }}
                  >
                    {company.name}
                  </Link>
                  :{" "}
                  {company.recent > 1
                    ? `${company.recent} hechos, el último`
                    : "un hecho"}{" "}
                  el {formatDay(company.last)}
                  {company.place &&
                    ` en ${placeName(places, company.place, place)}`}
                  .
                </li>
              ))}
            </ul>
          )}
          {left > 0 && (
            <p>
              <Link to={{ page: "empresas", query: { place } }}>
                {plural(left, "empresa más", "empresas más")}
              </Link>
            </p>
          )}
          <p className="muted">
            Noticias desde el {formatDay(data.from)}. Primero van las que ya
            habían sido atacadas antes: son las que más vuelven a serlo, muchas
            veces en otro distrito.{" "}
            {data.acts > 0 &&
              `La prensa nombra a la empresa en ${data.named} de ${plural(data.acts, "ataque", "ataques")} al transporte.`}
          </p>
        </>
      )}
    </section>
  );
}
