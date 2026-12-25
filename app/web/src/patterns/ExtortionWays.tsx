import { useContext, type ReactNode } from "react";

import { useApi, type ExtortionWays as Ways } from "../api.ts";
import { formatCount } from "../format.ts";
import { Link } from "../Link.tsx";
import { PlacesContext } from "../places.ts";
import { queryString, type Query } from "../router.ts";
import css from "./ExtortionWays.module.css";

/** With fewer cases than this a share only shows chance. */
const ENOUGH = 20;

const TRAIT_NAMES: Record<Ways["traits"][number]["trait"], string> = {
  madrugada: "Fue de madrugada",
  casa_o_negocio: "Fue en una casa o un negocio",
  trabajando: "La víctima estaba trabajando",
  pago_unico: "Pidieron un solo pago",
  heridos_o_muertos: "Hubo heridos o muertos",
};

/** Extortion with explosives beside extortion with shots. */
export function ExtortionWays({ query }: { query: Query }) {
  const places = useContext(PlacesContext);
  const filters: Query = {
    ...query,
    crime: "extorsion",
    days: "",
    from: "",
    to: "",
    moved: "",
  };
  const { data, error } = useApi<Ways>(
    `/acts/extortion${queryString(filters)}`,
  );
  if (error)
    return (
      <p className="error" role="alert">
        {error}
      </p>
    );
  if (!data || !data.cases.some(Boolean)) return null;

  const since: Query = { ...filters, from: data.halves[0]!.from };
  const departments = data.departments.filter(
    ({ cases: [explosives, shots] }) => explosives + shots >= ENOUGH,
  );

  return (
    <section className={css.section}>
      <h2>Extorsión: con explosivos o con disparos</h2>
      <p>
        En el país, los explosivos suelen ir contra un local y los disparos,
        contra personas que trabajan. Esta parte cuenta desde enero de 2025, sin
        importar el periodo elegido arriba.
      </p>
      <Traits traits={data.traits} />
      <div className={css.pair}>
        <WaysTable
          heading="Semestre"
          rows={data.halves.map(({ from, to, cases }, at) => ({
            key: from,
            name: halfName(from, at === data.halves.length - 1),
            cases,
            query: { ...since, from, to },
          }))}
        />
        {!query.place && departments.length > 1 && (
          <WaysTable
            heading="Departamento"
            rows={departments.map(({ place, cases }) => ({
              key: place,
              name: (
                <Link to={{ page: "victimas", query: { ...query, place } }}>
                  {places.get(place) ?? place}
                </Link>
              ),
              cases,
              query: { ...since, place },
            }))}
          />
        )}
      </div>
      <p className="muted">
        La barra muestra qué parte fue con explosivos y no sale con menos de{" "}
        {ENOUGH} casos. Compara las partes y no las cantidades, porque la prensa
        no cubre igual cada lugar ni cada año. No se cuentan los casos con
        explosivos y disparos a la vez. Si la víctima murió, el caso suele estar
        en homicidio y no aquí.
      </p>
    </section>
  );
}

function halfName(from: string, unfinished: boolean): string {
  const year = from.slice(0, 4);
  const months = from.endsWith("-01-01")
    ? "Enero a junio"
    : "Julio a diciembre";
  return `${months} de ${year}${unfinished ? " (hasta hoy)" : ""}`;
}

function Traits({ traits }: Pick<Ways, "traits">) {
  return (
    <table className={css.table}>
      <thead>
        <tr>
          <th scope="col">De los casos que lo dicen</th>
          <th scope="col">Explosivos</th>
          <th scope="col">Disparos</th>
        </tr>
      </thead>
      <tbody>
        {traits.map(({ trait, yes, known }) => (
          <tr key={trait}>
            <th scope="row">{TRAIT_NAMES[trait]}</th>
            <Share yes={yes[0]} known={known[0]} />
            <Share yes={yes[1]} known={known[1]} />
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const Share = ({ yes, known }: { yes: number; known: number }) => (
  <td>
    {known < ENOUGH ? "Pocos casos" : `${Math.round((100 * yes) / known)} %`}
    <small>de {formatCount(known)}</small>
  </td>
);

type WaysRow = {
  key: string;
  name: ReactNode;
  cases: Ways["cases"];
  /** What its counts open. */
  query: Query;
};

function WaysTable({ heading, rows }: { heading: string; rows: WaysRow[] }) {
  return (
    <table className={css.table}>
      <thead>
        <tr>
          <th scope="col">{heading}</th>
          <th scope="col">
            <i className={css.explosives} /> Explosivos
          </th>
          <th scope="col">
            <i className={css.shots} /> Disparos
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ key, name, cases: [explosives, shots], query }) => (
          <tr key={key}>
            <th scope="row">
              {name}
              {explosives + shots >= ENOUGH && (
                <span className={css.bar} aria-hidden>
                  <i className={css.explosives} style={{ flex: explosives }} />
                  <i className={css.shots} style={{ flex: shots }} />
                </span>
              )}
            </th>
            <td>
              <Cases
                cases={explosives}
                query={{ ...query, way: "explosivos" }}
              />
            </td>
            <td>
              <Cases cases={shots} query={{ ...query, way: "disparos" }} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const Cases = ({ cases, query }: { cases: number; query: Query }) =>
  cases ? (
    <Link to={{ page: "explorar", query }}>{formatCount(cases)}</Link>
  ) : (
    0
  );
