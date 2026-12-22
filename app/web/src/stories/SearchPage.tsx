import { Field } from "../Field.tsx";
import { useContext } from "react";

import { useApi, type Source } from "../api.ts";
import { PeriodSelect, type Change } from "../Filters.tsx";
import { formatDay, plural } from "../format.ts";
import { Link } from "../Link.tsx";
import { Pages } from "../Pages.tsx";
import { GoContext, queryString, type Query } from "../router.ts";
import { SearchBox } from "../SearchBox.tsx";

type Hit = Source & { snippet: string };
type Answer = { total: number; stories: Hit[] };

const PAGE = 50;

/** Buscar: the full text of every stored story, crime or not. */
export function SearchPage({ query }: { query: Query }) {
  const go = useContext(GoContext);
  const change: Change = (values) =>
    go({ page: "buscar", query: { ...query, ...values } });
  const filter = queryString(query);
  return (
    <div className="narrow">
      <h1>Buscar en las noticias</h1>
      <div className="filters">
        <SearchBox
          key={query.q}
          initial={query.q ?? ""}
          label="Nombre, alias, lugar o palabra"
          onSearch={(q) => change({ q })}
        />
        <PeriodSelect query={query} change={change} />
        <Field label="Orden">
          <select
            value={query.order ?? ""}
            onChange={(e) => change({ order: e.target.value })}
          >
            <option value="">Más parecidas primero</option>
            <option value="date">Más recientes primero</option>
          </select>
        </Field>
      </div>
      {query.q ? (
        <>
          <Total path={`/stories${filter}`} />
          <Pages<Answer>
            key={filter}
            path={(page) =>
              `/stories${queryString({ ...query, page: String(page) })}`
            }
          >
            {({ stories }) => ({
              rows: stories.map((s) => <StoryHit key={s.id} story={s} />),
              full: stories.length === PAGE,
            })}
          </Pages>
        </>
      ) : (
        <p className="lead">
          Busca en el texto completo de las noticias. Una noticia debe tener
          todas las palabras que escribas.
        </p>
      )}
    </div>
  );
}

function Total({ path }: { path: string }) {
  const { data } = useApi<Answer>(path);
  if (!data) return null;
  return data.total ? (
    <p className="muted" aria-live="polite">
      {plural(data.total, "noticia", "noticias")}
    </p>
  ) : (
    <p className="empty">
      Ninguna noticia tiene todas esas palabras. Prueba con menos palabras o con
      otro periodo.
    </p>
  );
}

function StoryHit({ story }: { story: Hit }) {
  return (
    <article className="hit">
      <h2>
        <Link to={{ page: "noticias", id: story.id }}>{story.title}</Link>
      </h2>
      <p className="muted">
        {story.outlet}, {formatDay(story.published)}
      </p>
      <p>
        <Marked text={story.snippet} />
      </p>
    </article>
  );
}

/** The API wraps each match between the control characters 2 and 3. */
function Marked({ text }: { text: string }) {
  return text.split("\u0002").map((part, i) => {
    const [match, rest] = i === 0 ? ["", part] : part.split("\u0003");
    return (
      // eslint-disable-next-line react/no-array-index-key
      <span key={i}>
        {match && <mark>{match}</mark>}
        {rest}
      </span>
    );
  });
}
