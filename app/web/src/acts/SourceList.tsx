import type { Source } from "../api.ts";
import { formatDay } from "../format.ts";
import { Link } from "../Link.tsx";
import css from "./SourceList.module.css";

/** Stories, with the sentences that name the act's groups. */
export function SourceList({ sources }: { sources: Source[] }) {
  return (
    <ul className={css.sources}>
      {sources.map((s) => (
        <li key={s.id}>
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
        </li>
      ))}
    </ul>
  );
}
