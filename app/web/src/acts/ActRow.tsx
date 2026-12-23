import { useContext, useState } from "react";

import { peopleText } from "../../../src/news/labels.ts";
import { useApi, type Act, type Source } from "../api.ts";
import {
  actTitle,
  formatDay,
  plural,
  roleName,
  targetName,
} from "../format.ts";
import { Link } from "../Link.tsx";
import { placeName, PlacesContext } from "../places.ts";

/**
 * One act: what, where, who and how. Its sources open in place, so a reader
 * checks a claim without losing the list.
 */
export function ActRow({
  act,
  role,
  open = false,
  heading: Heading = "h3",
}: {
  act: Act;
  /** What the group whose page this is did in the act. */
  role?: string;
  open?: boolean;
  heading?: "h2" | "h3";
}) {
  const places = useContext(PlacesContext);
  const [shown, setShown] = useState(open);
  const people = peopleText(act.people);
  return (
    <article className="act">
      <div className="act-date">
        <time dateTime={act.date}>{formatDay(act.date)}</time>
        {!act.dated && <span className="muted">publicación</span>}
      </div>
      <div className="act-body">
        <Heading>
          {actTitle(act)}
          <span className="act-place">
            {act.spot && `${act.spot}. `}
            {act.ubigeo ? placeName(places, act.ubigeo) : "Lugar no indicado"}
          </span>
        </Heading>
        <p>{act.summary}</p>
        {act.target && (
          <p className="act-method">
            <b>Víctima:</b> {targetName(act.target)}
          </p>
        )}
        {people && (
          <p className="act-method">
            <b>Personas:</b> {people}
          </p>
        )}
        {act.method && (
          <p className="act-method">
            <b>Modalidad:</b> {act.method}
          </p>
        )}
        {(act.groups.length > 0 || role) && (
          <ul className="act-groups">
            {role && !role.endsWith("autor") && (
              <li>
                En este hecho figura como <b>{roleName(role)}</b>
              </li>
            )}
            {act.groups.map((g) => (
              <li key={g.id}>
                <Link to={{ page: "grupos", id: g.id }}>{g.name}</Link>{" "}
                <span className="muted">{roleName(g.role)}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="act-foot">
          <button
            type="button"
            className="link"
            aria-expanded={shown}
            onClick={() => setShown(!shown)}
          >
            {shown ? "Ocultar" : "Ver"}{" "}
            {plural(act.stories, "noticia", "noticias")}
          </button>
          {!open && (
            <Link to={{ page: "hechos", id: act.id }}>Abrir el hecho</Link>
          )}
        </div>
        {shown && <Sources act={act.id} />}
      </div>
    </article>
  );
}

function Sources({ act }: { act: number }) {
  const { data, error } = useApi<{ sources: Source[] }>(`/acts/${act}`);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">Cargando…</p>;
  return (
    <ul className="sources">
      {data.sources.map((s) => (
        <li key={s.id}>
          <Link to={{ page: "noticias", id: s.id }}>{s.title}</Link>
          <span className="muted">
            {s.outlet}, {formatDay(s.published)} ·{" "}
            <a href={s.url} target="_blank" rel="noreferrer">
              Original
            </a>
          </span>
          {s.quotes.map((quote) => (
            <blockquote key={quote}>{quote}</blockquote>
          ))}
        </li>
      ))}
    </ul>
  );
}
