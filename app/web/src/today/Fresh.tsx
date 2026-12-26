import { Fragment, useContext, useState } from "react";

import type { NewCase, NewCases } from "../../../src/news/whats-new.ts";
import { ActRow } from "../acts/ActRow.tsx";
import { useApi, type Group } from "../api.ts";
import { request } from "../auth/session.ts";
import { DeskContext } from "../desk/desk.ts";
import { NewSteps } from "../desk/NewSteps.tsx";
import { titleParts } from "../explore/title.ts";
import { formatCount, formatMoment, plural } from "../format.ts";
import { Link } from "../Link.tsx";
import { PlacesContext } from "../places.ts";
import { queryString, type Query } from "../router.ts";
import css from "./Fresh.module.css";

type Answer = { since: string; until: string | null; searches: NewCases[] };

/** What opened or moved in the area and the followed searches since last seen. */
export function Fresh({ place }: { place: string }) {
  const { ready, follows } = useContext(DeskContext);
  // The server ignores the count. It asks again when a search is let go.
  const { data, error, reload } = useApi<Answer>(
    ready
      ? `/desk/new${queryString({ place, siguiendo: String(follows.length) })}`
      : null,
  );
  const groups = useApi<{ groups: Group[] }>("/groups").data?.groups ?? [];
  /** Where the last visit ended, to undo marking this one as seen. */
  const [before, setBefore] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  if (error)
    return (
      <p className="error" role="alert">
        {error}
      </p>
    );
  if (!data) return <p className="empty">Cargando novedades…</p>;

  const { since, until, searches } = data;
  const total = searches.reduce((sum, s) => sum + s.total, 0);
  const see = (moment: string, undo: string | null) =>
    request("/desk/seen", "POST", { until: moment })
      .then(() => {
        setBefore(undo);
        setFailed(null);
        reload();
      })
      .catch((err: Error) => setFailed(err.message));

  return (
    <section className={css.fresh}>
      <header className={css.heading}>
        <h2>
          {total
            ? `${plural(total, "caso", "casos")} con novedades desde el ${formatMoment(since)}`
            : `Nada nuevo desde el ${formatMoment(since)}`}
        </h2>
        <div className={css.controls}>
          {before && (
            <button type="button" onClick={() => see(before, null)}>
              Deshacer
            </button>
          )}
          {total > 0 && until && (
            <button type="button" onClick={() => see(until, since)}>
              Marcar todo como visto
            </button>
          )}
        </div>
      </header>
      {failed && (
        <p className="error" role="alert">
          {failed}
        </p>
      )}
      {searches.map((search) => (
        <Search
          key={search.query}
          search={search}
          groups={groups}
          followed={follows.includes(search.query)}
          alone={searches.length === 1}
        />
      ))}
      <p>
        <Link to={{ page: "explorar", query: { place } }}>
          Ver todos los casos
        </Link>
      </p>
    </section>
  );
}

const FIRST = 6;

/** One search: its new cases, then the known ones that moved, then the old. */
function Search({
  search,
  groups,
  followed,
  alone,
}: {
  search: NewCases;
  groups: Group[];
  followed: boolean;
  /** The only search needs no name: the page already says the place. */
  alone: boolean;
}) {
  const places = useContext(PlacesContext);
  const { toggleFollow } = useContext(DeskContext);
  const [all, setAll] = useState(false);
  const query: Query = Object.fromEntries(new URLSearchParams(search.query));
  const name =
    titleParts(query, null, null, places)
      .map((part) =>
        part.filter === "group"
          ? (groups.find((g) => g.id === Number(query.group))?.name ??
            part.text)
          : part.text,
      )
      .join(", ") || "Perú";

  const kinds: [string, NewCase[]][] = [
    ["Casos nuevos", search.cases.filter((c) => !c.steps.length && !c.old)],
    [
      "Casos conocidos que avanzaron",
      search.cases.filter((c) => c.steps.length),
    ],
    [
      "Casos antiguos que volvieron a la prensa",
      search.cases.filter((c) => !c.steps.length && c.old),
    ],
  ];
  const ordered = kinds.flatMap(([, cases]) => cases);
  const shown = all ? ordered : ordered.slice(0, FIRST);
  const hidden = ordered.length - shown.length;

  return (
    <div className={css.search}>
      {(!alone || followed) && (
        <header className={css.name}>
          <h3>
            {followed ? (
              <Link to={{ page: "explorar", query }}>{name}</Link>
            ) : (
              `Lo demás en ${name}`
            )}
          </h3>
          {followed && (
            <button
              type="button"
              className="link"
              aria-label={`Dejar de seguir ${name}`}
              onClick={() => toggleFollow(query)}
            >
              Dejar de seguir
            </button>
          )}
        </header>
      )}
      {!search.total && !alone && <p className="muted">Sin novedades.</p>}
      {kinds
        .map(([kind, cases]) => ({
          kind,
          cases: cases.filter((c) => shown.includes(c)),
        }))
        .filter(({ cases }) => cases.length)
        .map(({ kind, cases }) => (
          <Fragment key={kind}>
            <h4 className={css.kind}>{kind}</h4>
            <div>
              {cases.map(({ act, steps }) => (
                <ActRow key={act.id} act={act} within={query.place} dated>
                  {steps.length > 0 && <NewSteps steps={steps} />}
                </ActRow>
              ))}
            </div>
          </Fragment>
        ))}
      {hidden > 0 && (
        <button type="button" className="link" onClick={() => setAll(true)}>
          Ver {formatCount(hidden)} más
        </button>
      )}
      {all && search.total > ordered.length && (
        <p className="muted">
          Se muestran {ordered.length} de {formatCount(search.total)}, los más
          graves primero.
        </p>
      )}
    </div>
  );
}
