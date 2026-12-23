import { useApi, type Act, type Source } from "../api.ts";
import { ActRow } from "../acts/ActRow.tsx";
import { formatDay } from "../format.ts";

/** One story, whole, with the acts read from it. */
export function StoryPage({ id }: { id: number }) {
  const { data, error } = useApi<{
    story: Source & { text: string; page: string | null };
    acts: Act[];
  }>(`/stories/${id}`);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="empty">Cargando…</p>;
  const { story, acts } = data;
  return (
    <div className="narrow">
      <h1>{story.title}</h1>
      <p className="muted">
        {story.outlet}, {formatDay(story.published)} ·{" "}
        <a href={story.url} target="_blank" rel="noreferrer">
          Ver en el medio
        </a>
        {story.page && (
          <>
            {" · "}
            <a href={`/api/v1/stories/${story.id}/page`} download>
              Descargar el original (HTML)
            </a>
          </>
        )}
      </p>
      {acts.length > 0 && (
        <section className="story-acts">
          <h2>
            {acts.length === 1 ? "El hecho" : "Los hechos"} de esta noticia
          </h2>
          {acts.map((a) => (
            <ActRow key={a.id} act={a} />
          ))}
        </section>
      )}
      <section className="story">
        <h2>Texto</h2>
        {story.text.split(/\n+/).map((paragraph, i) => (
          // eslint-disable-next-line react/no-array-index-key
          <p key={i}>{paragraph}</p>
        ))}
      </section>
    </div>
  );
}
