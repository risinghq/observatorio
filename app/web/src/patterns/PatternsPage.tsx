import { useContext, type ReactNode } from "react";

import { useApi, type GroupInfo, type Patterns } from "../api.ts";
import { CrimePick } from "../explore/CrimePick.tsx";
import { Period } from "../explore/Period.tsx";
import { titleParts } from "../explore/title.ts";
import { formatCount, plural, settingName } from "../format.ts";
import { Link } from "../Link.tsx";
import { PlacesContext } from "../places.ts";
import { GoContext, queryString, withFilters, type Query } from "../router.ts";
import { Ages } from "./Ages.tsx";
import { ExtortionWays } from "./ExtortionWays.tsx";
import css from "./PatternsPage.module.css";
import { TradeHours } from "./TradeHours.tsx";

/** Who is attacked, at what hour and where, as far as the press says. */
export function PatternsPage({ query }: { query: Query }) {
  const places = useContext(PlacesContext);
  const go = useContext(GoContext);
  // The violent crimes are read whole, common or not.
  const filters: Query = { ...query, todo: "1" };
  const { data, error } = useApi<Patterns>(
    `/acts/patterns${queryString(filters)}`,
  );
  const { data: info } = useApi<GroupInfo>(
    Number(query.group) ? `/groups/${query.group}` : null,
  );
  const change = (values: Query) =>
    go({ page: "victimas", query: withFilters(query, values) });
  // The crime has its own control.
  const about = titleParts({ ...query, crime: "" }, info, null, places);

  return (
    <div className={css.page}>
      <header className={css.heading}>
        <h1>Víctimas y horas</h1>
        {about.length > 0 && (
          <p>
            {about.map((p) => p.text).join(", ")}.{" "}
            <Link
              to={{
                page: "victimas",
                query: { days: query.days ?? "", crime: query.crime ?? "" },
              }}
            >
              Quitar filtros
            </Link>
          </p>
        )}
        <div className={css.controls}>
          <CrimePick query={query} change={change} />
          <Period query={query} change={change} />
        </div>
      </header>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : data ? (
        <Found patterns={data} filters={filters} />
      ) : (
        <p className="empty">Cargando…</p>
      )}
      {(!query.crime || query.crime === "extorsion") && (
        <ExtortionWays query={query} />
      )}
    </div>
  );
}

function Found({ patterns, filters }: { patterns: Patterns; filters: Query }) {
  const { acts, read, shifts, trades, settings, dead } = patterns;
  if (!read)
    return (
      <p className="empty">
        {acts
          ? "Todavía no se leyeron las víctimas de estos hechos. Prueba con más días."
          : "No hay hechos violentos con estos filtros. Prueba con más días."}
      </p>
    );
  const timed = shifts.reduce((a, b) => a + b, 0);
  const placed = settings.reduce((sum, [, n]) => sum + n, 0);
  return (
    <>
      <p>
        {read < acts &&
          `Se leyeron las víctimas de ${formatCount(read)} de ${plural(acts, "hecho", "hechos")}; el resto está en camino. `}
        Son los hechos que cuenta la prensa, que no son todos.{" "}
        <Link
          to={{
            page: "cobertura",
            query: { place: (filters.place ?? "").slice(0, 2) },
          }}
        >
          Cuánto cubre la prensa
        </Link>
      </p>
      <Section
        title="A quiénes atacan y a qué hora"
        note={`${formatCount(timed)} de ${plural(read, "hecho leído dice", "hechos leídos dicen")} la hora o la parte del día.`}
      >
        <TradeHours
          read={read}
          shifts={shifts}
          trades={trades}
          filters={filters}
        />
      </Section>
      <div className={css.pair}>
        <Section
          title="Edad de los muertos"
          note={`De ${plural(dead.people, "muerto", "muertos")}, la prensa no dice la edad de ${formatCount(dead.noAge)} ni el sexo de ${formatCount(dead.noSex)}.`}
        >
          <Ages ages={patterns.ages} />
        </Section>
        <Section
          title="En qué clase de lugar"
          note={`${formatCount(placed)} de ${plural(read, "hecho leído lo dice", "hechos leídos lo dicen")}.`}
        >
          <Settings settings={settings} filters={filters} />
        </Section>
      </div>
    </>
  );
}

function Section({
  title,
  note,
  children,
}: {
  title: string;
  note: string;
  children: ReactNode;
}) {
  return (
    <section className={css.section}>
      <h2>{title}</h2>
      {children}
      <p className="muted">{note}</p>
    </section>
  );
}

function Settings({
  settings,
  filters,
}: {
  settings: Patterns["settings"];
  filters: Query;
}) {
  const most = settings[0]?.[1] ?? 1;
  return (
    <ul className={css.settings}>
      {settings.map(([setting, acts]) => (
        <li key={setting}>
          <Link to={{ page: "explorar", query: { ...filters, setting } }}>
            {settingName(setting)}
          </Link>
          <span>{formatCount(acts)}</span>
          <i style={{ width: `${(100 * acts) / most}%` }} />
        </li>
      ))}
    </ul>
  );
}
