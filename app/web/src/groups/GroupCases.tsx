import { ActRow } from "../acts/ActRow.tsx";
import { useApi, type Act, type BriefAct } from "../api.ts";
import { Sources } from "../brief/Sources.tsx";
import { plural } from "../format.ts";
import { Link } from "../Link.tsx";
import { Source } from "../parts/Heading.tsx";
import { Part } from "../parts/Part.tsx";
import { queryString } from "../router.ts";
import { Failed } from "./Failed.tsx";
import css from "./GroupCases.module.css";

const FIRST = 8;

/** The newest cases with who tells them, and the way to all the others. */
export function GroupCases({
  group,
  accused,
  total,
  hasMembers,
}: {
  group: number;
  /** Whether other groups carry its name. */
  hasMembers: boolean;
  /** Whether to show only the cases the press accuses it of. */
  accused: boolean;
  /** The cases where it appears in any way. */
  total: number;
}) {
  const newest = useApi<{ acts: Act[] }>(
    `/acts${queryString({ group: String(group), accused: accused ? "1" : "" })}`,
  );
  const acts = newest.data?.acts.slice(0, FIRST);
  const told = useApi<{ acts: BriefAct[] }>(
    acts?.length
      ? `/acts/brief?hechos=${acts.map((act) => act.id).join()}`
      : null,
  );
  const sources = new Map(told.data?.acts.map((act) => [act.id, act.sources]));

  return (
    <Part
      title={
        accused ? "Los últimos casos de que lo acusan" : "Los últimos casos"
      }
      aside={<Source of="prensa" />}
    >
      {newest.error ? (
        <Failed error={newest.error} retry={newest.reload} />
      ) : !acts ? (
        <p className="empty">Cargando…</p>
      ) : acts.length === 0 ? (
        <p className="empty">No queda ningún caso con este nombre.</p>
      ) : (
        <div className={css.cases}>
          {acts.map((act) => (
            <ActRow key={act.id} act={act} dated>
              <Sources sources={sources.get(act.id) ?? []} />
            </ActRow>
          ))}
        </div>
      )}
      {told.error && (
        <p className="error" role="alert">
          No se pudieron cargar las fuentes. Abre un caso para verlas.
        </p>
      )}
      {total > 0 && (
        <p className={css.all}>
          <Link to={{ page: "casos", query: { group: String(group) } }}>
            {total === 1
              ? "Ver el caso en la lista"
              : `Ver los ${plural(total, "caso", "casos")} en que aparece`}
          </Link>
          {hasMembers && (
            <Link
              to={{
                page: "casos",
                query: { group: String(group), family: "1" },
              }}
            >
              Sumar los de grupos que llevan su nombre
            </Link>
          )}
        </p>
      )}
    </Part>
  );
}
