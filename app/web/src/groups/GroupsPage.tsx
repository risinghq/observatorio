import { Field } from "../Field.tsx";
import { useContext, useState } from "react";

import { useApi, type Group } from "../api.ts";
import {
  CrimeSelect,
  PeriodSelect,
  PlaceSelect,
  type Change,
} from "../Filters.tsx";
import {
  countList,
  crimeName,
  fold,
  formatCount,
  formatDay,
  plural,
} from "../format.ts";
import { Link } from "../Link.tsx";
import { placeName, PlacesContext } from "../places.ts";
import { GoContext, queryString, type Query } from "../router.ts";

/** Grupos: who acts, how much, in what and where. The first screen. */
export function GroupsPage({ query }: { query: Query }) {
  const go = useContext(GoContext);
  const places = useContext(PlacesContext);
  const [name, setName] = useState("");
  const { order, ...filters } = query;
  const { data, error } = useApi<{ groups: Group[] }>(
    `/groups${queryString(filters)}`,
  );
  const change: Change = (values) =>
    go({ page: "grupos", query: { ...query, ...values } }, "replace");

  const found = data?.groups.filter((g) => fold(g.name).includes(fold(name)));
  if (order === "last") found?.sort((a, b) => b.last.localeCompare(a.last));

  return (
    <>
      <h1>Grupos criminales</h1>
      <p className="lead">
        Grupos que la prensa señala como autores de un hecho. Lo que dice una
        noticia no prueba responsabilidad.
      </p>
      <div className="filters">
        <Field label="Nombre del grupo">
          <input
            type="search"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <CrimeSelect query={query} change={change} />
        <PlaceSelect query={query} change={change} />
        <PeriodSelect query={query} change={change} />
        <Field label="Orden">
          <select
            value={order ?? ""}
            onChange={(e) => change({ order: e.target.value })}
          >
            <option value="">Con más hechos primero</option>
            <option value="last">Más recientes primero</option>
          </select>
        </Field>
      </div>
      {error && <p className="error">{error}</p>}
      {!found && !error && <p className="empty">Cargando…</p>}
      {found?.length === 0 && (
        <p className="empty">
          Ningún grupo cumple estos filtros. Quita uno o amplía el periodo.
        </p>
      )}
      {found && found.length > 0 && (
        <>
          <p className="muted" aria-live="polite">
            {plural(found.length, "grupo", "grupos")}
          </p>
          <table className="table">
            <thead>
              <tr>
                <th>Grupo</th>
                <th className="num">Hechos</th>
                <th className="wide-only">Delitos</th>
                <th className="wide-only">Dónde</th>
                <th>Última vez</th>
              </tr>
            </thead>
            <tbody>
              {found.map((g) => (
                <tr key={g.id}>
                  <td className="name">
                    <Link to={{ page: "grupos", id: g.id }}>{g.name}</Link>
                  </td>
                  <td className="num">
                    {g.acts ? (
                      formatCount(g.acts)
                    ) : (
                      <span className="muted">
                        {plural(g.mentions, "mención", "menciones")}
                      </span>
                    )}
                  </td>
                  <td className="wide-only">
                    {countList(g.crimes, crimeName)}
                  </td>
                  <td className="wide-only">
                    {g.places.map(([code]) => (
                      <div key={code}>{placeName(places, code)}</div>
                    ))}
                  </td>
                  <td className="when">{formatDay(g.last)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
