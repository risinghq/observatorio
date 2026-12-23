import { peopleText } from "../../../src/news/labels.ts";
import { useApi, type Act, type Source } from "../api.ts";
import { formatDay, targetName } from "../format.ts";
import { Link } from "../Link.tsx";
import css from "./ActDetails.module.css";

/** How the act went, and the stories that say so. */
export function ActDetails({ act }: { act: Act }) {
  const { data, error } = useApi<{ sources: Source[] }>(`/acts/${act.id}`);
  const facts = [
    ["Lugar", act.spot],
    ["Víctima", act.target && targetName(act.target)],
    ["Personas", peopleText(act.people)],
    ["Modalidad", act.method],
    [
      "Fecha",
      !act.dated && "La noticia no dice el día: es la fecha de publicación",
    ],
  ].filter(([, value]) => value);
  return (
    <div className={css.details}>
      {facts.length > 0 && (
        <dl className={css.facts}>
          {facts.map(([name, value]) => (
            <div key={name as string}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="muted">Cargando noticias…</p>}
      <ul className={css.sources}>
        {data?.sources.map((s) => (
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
    </div>
  );
}
