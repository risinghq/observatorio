import { usePages, type Source } from "../api.ts";
import { formatDay, plural } from "../format.ts";
import { Link } from "../Link.tsx";
import { queryString, type Query } from "../router.ts";
import { Paged } from "./Paged.tsx";
import css from "./StoryList.module.css";

type Hit = Source & { snippet: string };

const PAGE = 50;

/** The stories with every word searched, whether or not they tell of a crime. */
export function StoryList({ query: { q, days, from, to } }: { query: Query }) {
  const list = usePages<{ total: number; stories: Hit[] }>(
    `/stories${queryString({ q, days, from, to })}`,
  );
  const total = list.pages[0]?.total ?? 0;
  return (
    <Paged
      list={list}
      full={list.pages.at(-1)?.stories.length === PAGE}
      empty={
        total === 0 &&
        "Ninguna noticia tiene todas esas palabras. Prueba con menos palabras o con otro periodo."
      }
    >
      <p className="muted">
        {plural(total, "noticia", "noticias")} con esas palabras, las más
        parecidas primero. Aquí solo cuentan las palabras y el periodo.
      </p>
      <div>
        <div className={css.names} aria-hidden="true">
          <span>Fecha</span>
          <span>Medio</span>
          <span>Noticia</span>
        </div>
        {list.pages
          .flatMap((p) => p.stories)
          .map((story) => (
            <article key={story.id} className={css.hit}>
              <div className={css.told}>
                <h2 className={css.title}>
                  <Link to={{ page: "noticias", id: story.id }}>
                    {story.title}
                  </Link>
                </h2>
                {story.snippet && (
                  <p>
                    <Marked text={story.snippet} />
                  </p>
                )}
              </div>
              <p>{formatDay(story.published)}</p>
              <p>{story.outlet}</p>
            </article>
          ))}
      </div>
    </Paged>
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
