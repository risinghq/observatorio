import { CaseTable } from "../acts/CaseTable.tsx";
import { useApi, type Act, type Source } from "../api.ts";
import { formatDay, plural } from "../format.ts";
import { Part } from "../parts/Part.tsx";
import css from "./StoryPage.module.css";

type Told = {
  story: Source & { text: string; page: string | null };
  acts: Act[];
};

/** One story, whole, beside the cases read from it. */
export function StoryPage({ id }: { id: number }) {
  const { data, error } = useApi<Told>(`/stories/${id}`);
  if (error)
    return (
      <p className="error" role="alert">
        {error}
      </p>
    );
  if (!data) return <p className="empty">Cargando…</p>;

  const { story, acts } = data;
  const text = story.text.trim();
  return (
    <article className={text ? `${css.page} ${css.told}` : css.page}>
      <header className={css.head}>
        <h1>{story.title}</h1>
        <p>
          <b>{story.outlet}</b>, {formatDay(story.published)}
        </p>
        <p className={css.links}>
          <a href={story.url} target="_blank" rel="noreferrer">
            Ver en el medio
          </a>
          {story.page && (
            <a href={`/api/v1/stories/${story.id}/page`} download>
              Descargar el original (HTML)
            </a>
          )}
        </p>
        {!text && (
          <p className="muted">
            No guardamos el texto completo de esta noticia.
          </p>
        )}
      </header>
      <div className={css.cases}>
        <Part
          title={
            acts.length
              ? `Cuenta ${plural(acts.length, "caso", "casos")}`
              : "No cuenta ningún caso"
          }
        >
          {acts.length > 0 ? (
            <CaseTable acts={acts} />
          ) : (
            <p>No se encontró en ella un delito con lugar y fecha.</p>
          )}
        </Part>
      </div>
      {text && (
        <div className={css.text}>
          <Part title="Texto de la noticia">
            {text.split(/\n+/).map((paragraph, i) => (
              // eslint-disable-next-line react/no-array-index-key
              <p key={i}>{paragraph}</p>
            ))}
          </Part>
        </div>
      )}
    </article>
  );
}
