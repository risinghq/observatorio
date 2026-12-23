import type { ActSource } from "../api.ts";
import { formatDay } from "../format.ts";
import { Link } from "../Link.tsx";
import css from "./SourceList.module.css";

/** Stories, with the sentences that name the act's groups. */
export function SourceList({
  sources,
  onTakeOut,
}: {
  sources: ActSource[];
  /** Takes stories out of the case. Absent when the reader may not. */
  onTakeOut?: (incidents: number[]) => void;
}) {
  return (
    <ul className={css.sources}>
      {sources.map((s) => (
        <li key={s.incident}>
          <Link to={{ page: "noticias", id: s.id }}>{s.title}</Link>
          <p className="muted">
            {s.outlet}, {formatDay(s.published)} ·{" "}
            <a href={s.url} target="_blank" rel="noreferrer">
              Ver en el medio
            </a>
          </p>
          {s.quotes.map((quote) => (
            <blockquote key={quote}>{quote}</blockquote>
          ))}
          {onTakeOut && !s.leaving && (
            <button
              type="button"
              className="link"
              aria-label={`No es de este caso: ${s.title}`}
              onClick={() => onTakeOut([s.incident])}
            >
              No es de este caso
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
