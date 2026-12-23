import { peopleText } from "../../../src/news/labels.ts";
import { useApi, type Act, type ActSources } from "../api.ts";
import { targetName } from "../format.ts";
import css from "./ActDetails.module.css";
import { SourceList } from "./SourceList.tsx";
import { Timeline } from "./Timeline.tsx";

/** What a date without its day means, by `dated`. */
const DATE_NOTES: Record<number, string> = {
  0: "La noticia no dice el día: es la fecha de publicación",
  2: "Las noticias solo dicen el mes",
  3: "Las noticias solo dicen el año",
};

/** How the act went, and the stories that say so. */
export function ActDetails({ act }: { act: Act }) {
  const { data, error } = useApi<ActSources>(`/acts/${act.id}`);
  const facts = [
    ["Lugar", act.spot],
    ["Víctima", act.target && targetName(act.target)],
    ["Personas", peopleText(act.people)],
    ["Modalidad", act.method],
    ["Fecha", DATE_NOTES[act.dated]],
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
      {data &&
        (data.steps.length > 1 ? (
          <Timeline steps={data.steps} sources={data.sources} />
        ) : (
          <SourceList sources={data.sources} />
        ))}
    </div>
  );
}
