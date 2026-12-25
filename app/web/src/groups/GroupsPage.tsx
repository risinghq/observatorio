import { useContext } from "react";

import { useApi, type GroupTrends } from "../api.ts";
import { CrimePick } from "../explore/CrimePick.tsx";
import { titleParts } from "../explore/title.ts";
import { formatDay } from "../format.ts";
import { Link } from "../Link.tsx";
import { PlacesContext } from "../places.ts";
import { GoContext, queryString, withFilters, type Query } from "../router.ts";
import { Segmented } from "../Segmented.tsx";
import { ActiveGroups } from "./ActiveGroups.tsx";
import css from "./GroupsPage.module.css";
import { NewGroups } from "./NewGroups.tsx";

const PERIODS = ["30", "90", "180"].map((value) => ({
  value,
  label: `${value} días`,
}));
const USUAL = "90";

/** Which groups the press names for the first time, and which it names more. */
export function GroupsPage({ query }: { query: Query }) {
  const places = useContext(PlacesContext);
  const go = useContext(GoContext);
  const { place = "", crime = "" } = query;
  const days = PERIODS.some((p) => p.value === query.days)
    ? query.days!
    : USUAL;
  const { data, error } = useApi<GroupTrends>(
    `/groups/trends${queryString({ place, crime, days })}`,
  );
  if (error)
    return (
      <p className="error" role="alert">
        {error}
      </p>
    );
  if (!data) return <p className="empty">Cargando…</p>;

  const filters = { place, crime };
  const about = titleParts(filters, null, null, places)
    .map((p) => p.text)
    .join(", ");
  const change = (values: Query) =>
    go({ page: "grupos", query: withFilters({ ...filters, days }, values) });
  const acts = (group: number) => ({
    page: "explorar" as const,
    query: {
      ...filters,
      from: data.now.from,
      to: data.now.to,
      group: String(group),
    },
  });
  return (
    <div className={css.page}>
      <header className={css.heading}>
        <Link to={{ page: "explorar", query: filters }}>
          Volver a los hechos
        </Link>
        <h1>Grupos nuevos y en crecimiento</h1>
        {about && <p>{about}</p>}
        <p className="muted">
          Grupos a los que la prensa atribuye al menos dos hechos entre el{" "}
          {formatDay(data.now.from)} y el {formatDay(data.now.to)}. Se comparan
          con los días anteriores, desde el {formatDay(data.before.from)}.
        </p>
        <div className={css.controls}>
          <Segmented
            label="Periodo"
            options={PERIODS}
            value={days}
            onPick={(value) => change({ days: value })}
          />
          <CrimePick query={query} change={change} />
        </div>
      </header>
      <NewGroups groups={data.fresh} acts={acts} />
      <ActiveGroups groups={data.active} acts={acts} />
      {data.uneven.length > 0 && (
        <details className={css.uneven}>
          <summary>
            Medios que no cuentan en esta página ({data.uneven.length})
          </summary>
          <p>
            Leímos muchas más noticias suyas en un periodo que en el otro, y eso
            haría crecer o caer a los grupos sin que nada cambie:{" "}
            {data.uneven.join(", ")}.
          </p>
        </details>
      )}
    </div>
  );
}
