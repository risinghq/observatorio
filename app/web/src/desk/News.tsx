import { Fragment, useContext, useState } from "react";

import type { NewCase, NewCases } from "../../../src/news/whats-new.ts";
import { ActRow } from "../acts/ActRow.tsx";
import { useApi, type Group } from "../api.ts";
import { request } from "../auth/session.ts";
import { titleParts } from "../explore/title.ts";
import { formatCount, formatMoment, plural } from "../format.ts";
import { Link } from "../Link.tsx";
import { PlacesContext } from "../places.ts";
import type { Query } from "../router.ts";
import { DeskContext } from "./desk.ts";
import css from "./News.module.css";
import { NewSteps } from "./NewSteps.tsx";

type Answer = { since: string; until: string | null; searches: NewCases[] };

/** What opened or moved in the followed searches since they were last seen. */
export function News() {
  const { ready, follows } = useContext(DeskContext);
  // The server ignores the count. It asks again when a search is let go.
  const { data, error, reload } = useApi<Answer>(
    ready ? `/desk/new?siguiendo=${follows.length}` : null,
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
  if (!data) return <p className="empty">Cargando…</p>;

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
    <div className={css.page}>
      <header className={css.heading}>
        <div>
          <h1>Novedades</h1>
          <p className={css.since}>
            {total
              ? `${plural(total, "caso", "casos")} desde el ${formatMoment(since)}`
              : `Nada nuevo desde el ${formatMoment(since)}`}
          </p>
        </div>
        <div className={css.controls}>
          {before && (
            <button type="button" onClick={() => see(before, null)}>
              Deshacer
            </button>
          )}
          {total > 0 && until && (
            <button
              type="button"
              className="primary"
              onClick={() => see(until, since)}
            >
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
      {!follows.length && (
        <p className={css.hint}>
          Todavía no sigues nada, así que esto es todo el Perú. Busca un lugar,
          un grupo o un delito y pulsa <b>Seguir</b>: aquí verás solo lo suyo.
        </p>
      )}
      {searches.map((s) => (
        <Followed key={s.query} search={s} groups={groups} />
      ))}
      <p>
        <Link to={{ page: "explorar" }}>Ver todos los hechos</Link>
      </p>
    </div>
  );
}

const FIRST = 10;

/** One followed search: its new cases, then the older ones back in the press. */
function Followed({ search, groups }: { search: NewCases; groups: Group[] }) {
  const places = useContext(PlacesContext);
  const { toggleFollow } = useContext(DeskContext);
  const [all, setAll] = useState(false);
  const query: Query = Object.fromEntries(new URLSearchParams(search.query));
  const name = titleParts(query, null, null, places)
    .map((p) =>
      p.filter === "group"
        ? (groups.find((g) => g.id === Number(query.group))?.name ?? p.text)
        : p.text,
    )
    .join(", ");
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
    <section className={css.search}>
      <header className={css.name}>
        <h2>
          {name ? <Link to={{ page: "explorar", query }}>{name}</Link> : "Perú"}
        </h2>
        {name && (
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
      {!search.total && <p className="muted">Sin novedades.</p>}
      {kinds
        .map(([kind, cases]) => ({
          kind,
          cases: cases.filter((c) => shown.includes(c)),
        }))
        .filter(({ cases }) => cases.length)
        .map(({ kind, cases }) => (
          <Fragment key={kind}>
            <h3 className={css.kind}>{kind}</h3>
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
    </section>
  );
}
