import { Field } from "../Field.tsx";
import { useContext } from "react";

import { useApi, type Act, type Group, type Summary } from "../api.ts";
import { Months } from "../Bars.tsx";
import {
  CrimeSelect,
  PeriodSelect,
  PlaceSelect,
  TargetSelect,
  type Change,
} from "../Filters.tsx";
import { formatCount, plural } from "../format.ts";
import { CountMap } from "../map/CountMap.tsx";
import { Pages } from "../Pages.tsx";
import { GoContext, queryString, type Query } from "../router.ts";
import { SearchBox } from "../SearchBox.tsx";
import { ActRow } from "./ActRow.tsx";

/** Hechos: where and when, on a map and in a list with the same filters. */
export function ActsPage({ query }: { query: Query }) {
  const go = useContext(GoContext);
  const change: Change = (values) =>
    go({ page: "hechos", query: clean({ ...query, ...values }) }, "replace");
  const filter = queryString(query);
  const { data: summary, error } = useApi<Summary>(`/acts/summary${filter}`);
  // The map keeps the whole province on show when a district is chosen.
  const mapFilter = queryString({ ...query, place: query.place?.slice(0, 4) });
  const wider = useApi<Summary>(
    mapFilter === filter ? null : `/acts/summary${mapFilter}`,
  );
  const mapped = mapFilter === filter ? summary : wider.data;

  return (
    <>
      <h1>Hechos</h1>
      <div className="filters">
        <CrimeSelect query={query} change={change} />
        <TargetSelect query={query} change={change} />
        <PlaceSelect query={query} change={change} />
        <PeriodSelect query={query} change={change} />
        <GroupSelect query={query} change={change} />
        <SearchBox
          key={query.q}
          initial={query.q ?? ""}
          label="Palabras en la noticia"
          onSearch={(q) => change({ q })}
        />
        {filter && (
          <button
            type="button"
            className="link"
            onClick={() => go({ page: "hechos" })}
          >
            Quitar filtros
          </button>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      <div className="split">
        <div className="split-side stays">
          <CountMap
            counts={mapped?.places ?? null}
            total={mapped?.total ?? 0}
            place={query.place ?? ""}
            onPick={(place) => change({ place })}
          />
        </div>
        <section aria-label="Lista de hechos">
          {summary && (
            <>
              <div className="acts-head">
                <h2 aria-live="polite">
                  {plural(summary.total, "hecho", "hechos")}
                </h2>
                {summary.total > 0 && (
                  <span>
                    Descargar{" "}
                    <a href={`/api/v1/acts.xlsx${filter}`} download>
                      Excel
                    </a>{" "}
                    o{" "}
                    <a href={`/api/v1/acts.zip${filter}`} download>
                      Excel con las noticias originales (ZIP)
                    </a>
                  </span>
                )}
              </div>
              {summary.total > 0 ? (
                <Months
                  counts={summary.months}
                  from={query.from}
                  to={query.to}
                  onPick={change}
                />
              ) : (
                <p className="empty">
                  Ningún hecho cumple estos filtros. Quita uno o amplía el
                  periodo.
                </p>
              )}
            </>
          )}
          {summary?.total !== 0 && (
            <Pages<{ acts: Act[]; page: number }>
              key={filter}
              path={(page) =>
                `/acts${queryString({ ...query, page: String(page) })}`
              }
            >
              {({ acts, page }) => ({
                rows: acts.map((a) => <ActRow key={a.id} act={a} />),
                full: acts.length === page,
              })}
            </Pages>
          )}
        </section>
      </div>
    </>
  );
}

const clean = (query: Query): Query =>
  Object.fromEntries(Object.entries(query).filter(([, v]) => v));

function GroupSelect({ query, change }: { query: Query; change: Change }) {
  const { data } = useApi<{ groups: Group[] }>("/groups");
  return (
    <Field label="Grupo">
      <select
        value={query.group ?? ""}
        onChange={(e) => change({ group: e.target.value })}
      >
        <option value="">Con o sin grupo</option>
        <option value="any">Con algún grupo</option>
        {data?.groups.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name} ({formatCount(g.acts + g.mentions)})
          </option>
        ))}
      </select>
    </Field>
  );
}
