import { Fragment } from "react";

import { BACKING_NAMES, ROLE_NAMES } from "../../../src/news/labels.ts";
import type { ActSource, GroupRef } from "../api.ts";
import { formatDay, plural } from "../format.ts";
import { Link } from "../Link.tsx";
import { isAccused } from "./accusation.ts";
import css from "./Accused.module.css";

/** Quotes shown at most: a case told for years holds hundreds. */
const QUOTES = 12;

/** Whom the press accuses, who backs it, and the sentences that say so. */
export function Accused({
  groups,
  sources,
}: {
  groups: GroupRef[];
  sources: ActSource[];
}) {
  if (!groups.length)
    return <p className={css.none}>Ninguna noticia nombra a un grupo.</p>;

  const accused = groups.filter(isAccused);
  const mentioned = groups.filter((g) => !isAccused(g));
  const quoted = sources.flatMap((s) =>
    s.quotes.map((quote) => ({ source: s, quote })),
  );
  return (
    <div className={css.accused}>
      {accused.length > 0 ? (
        <ul className={css.groups}>
          {accused.map((g) => (
            <li key={g.id}>
              <Link to={{ page: "grupos", id: g.id }}>{g.name}</Link>
              <p>{claimText(g)}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className={css.none}>Ninguna noticia acusa a un grupo.</p>
      )}
      {mentioned.length > 0 && (
        <p className={css.mentioned}>
          Mencionados, sin ser el autor:{" "}
          {mentioned.map((g, i) => (
            <Fragment key={g.id}>
              {i > 0 && ", "}
              <Link to={{ page: "grupos", id: g.id }}>{g.name}</Link>
            </Fragment>
          ))}
        </p>
      )}
      {quoted.length > 0 && (
        <details className={css.quotes}>
          <summary>Qué dicen las noticias ({quoted.length})</summary>
          {quoted.slice(0, QUOTES).map(({ source, quote }) => (
            <figure key={`${source.incident} ${quote}`}>
              <blockquote>{quote}</blockquote>
              <figcaption className="muted">
                {source.outlet}, {formatDay(source.published)}
              </figcaption>
            </figure>
          ))}
          {quoted.length > QUOTES && (
            <p className="muted">
              Se muestran {QUOTES} de {plural(quoted.length, "frase", "frases")}
              .
            </p>
          )}
        </details>
      )}
      <p className="muted">
        Lo que dice una noticia no prueba la responsabilidad de nadie.
      </p>
    </div>
  );
}

/** "Presunto autor. Fuente: dos o más medios" */
function claimText(group: GroupRef): string {
  const role = (ROLE_NAMES as Record<string, string>)[group.role] ?? group.role;
  const claim = role[0]!.toUpperCase() + role.slice(1);
  return `${claim}. Fuente: ${BACKING_NAMES[group.backing].toLowerCase()}`;
}
