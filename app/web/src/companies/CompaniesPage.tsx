import { useContext } from "react";

import { useApi, type AttackedCompanies } from "../api.ts";
import { formatDay, plural } from "../format.ts";
import { Link } from "../Link.tsx";
import { placeName, PlacesContext } from "../places.ts";
import { GoContext, queryString, type Query } from "../router.ts";
import { Segmented } from "../Segmented.tsx";
import css from "./CompaniesPage.module.css";
import { CompanyRow } from "./CompanyRow.tsx";

const PERIODS = ["30", "90"].map((value) => ({
  value,
  label: `${value} días`,
}));

/** The transport companies attacked lately, which are the likeliest to be again. */
export function CompaniesPage({ query }: { query: Query }) {
  const places = useContext(PlacesContext);
  const go = useContext(GoContext);
  const { place = "" } = query;
  const days = PERIODS.some((p) => p.value === query.days) ? query.days! : "30";
  const { data, error } = useApi<AttackedCompanies>(
    `/companies${queryString({ place, days })}`,
  );
  if (error)
    return (
      <p className="error" role="alert">
        {error}
      </p>
    );
  if (!data) return <p className="empty">Cargando…</p>;

  const { companies } = data;
  return (
    <div className={css.page}>
      <header className={css.heading}>
        <Link to={{ page: "explorar", query: { place, target: "transporte" } }}>
          Volver a los hechos
        </Link>
        <h1>Empresas de transporte atacadas</h1>
        {place && <p>{placeName(places, place)}</p>}
        <p className="muted">
          Empresas atacadas o amenazadas desde el {formatDay(data.from)}, según
          la prensa. Primero van las que ya habían sido atacadas antes: son las
          que más vuelven a serlo, muchas veces en otro distrito.
        </p>
        <Segmented
          label="Periodo"
          options={PERIODS}
          value={days}
          onPick={(value) =>
            go({ page: "empresas", query: { place, days: value } })
          }
        />
      </header>
      {companies.length === 0 ? (
        <p>Ninguna noticia del periodo nombra a una empresa atacada.</p>
      ) : (
        <ul className={css.list}>
          {companies.map((company) => (
            <CompanyRow
              key={company.name}
              company={company}
              since={data.since}
            />
          ))}
        </ul>
      )}
      {data.acts > 0 && (
        <p className="muted">
          La prensa nombra a la empresa en {data.named} de{" "}
          {plural(data.acts, "ataque", "ataques")} al transporte en el periodo.
          Una empresa que no está aquí también puede haber sido atacada.
        </p>
      )}
    </div>
  );
}
