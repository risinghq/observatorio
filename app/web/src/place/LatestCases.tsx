import { useApi, type Act } from "../api.ts";
import { ActRow } from "../acts/ActRow.tsx";
import { formatCount } from "../format.ts";
import { Link } from "../Link.tsx";
import { Source } from "../parts/Heading.tsx";
import { Part } from "../parts/Part.tsx";
import { queryString } from "../router.ts";
import css from "./PlaceAnswers.module.css";

const FIRST = 5;

/** The newest cases of a place, and the way to all of them. */
export function LatestCases({
  place,
  total,
}: {
  place: string;
  /** The cases of the last six months, or null while they load. */
  total: number | null;
}) {
  const query = { place, days: "180" };
  const { data, error } = useApi<{ acts: Act[] }>(`/acts${queryString(query)}`);

  return (
    <div className={css.unprinted}>
      <Part title="Últimos casos" aside={<Source of="prensa" />}>
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : !data ? (
          <p className="empty">Cargando…</p>
        ) : data.acts.length === 0 ? (
          <p>Las noticias no cuentan ningún caso aquí en 6 meses.</p>
        ) : (
          <div>
            {data.acts.slice(0, FIRST).map((act) => (
              <ActRow key={act.id} act={act} within={place} dated />
            ))}
          </div>
        )}
        {total !== null && total > FIRST && (
          <p className={css.links}>
            <Link to={{ page: "casos", query }}>
              Ver los {formatCount(total)} casos
            </Link>
          </p>
        )}
      </Part>
    </div>
  );
}
