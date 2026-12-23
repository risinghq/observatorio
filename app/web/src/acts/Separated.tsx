import type { Act } from "../api.ts";
import { actTitle, formatWhen, plural } from "../format.ts";
import { Link } from "../Link.tsx";
import css from "./Separated.module.css";

/** What an analyst took out of the case, each with its way back. */
export function Separated({
  leaving,
  acts,
  onJoin,
}: {
  /** Stories that leave at the next rebuild. */
  leaving: number;
  acts: Act[];
  /** Joins the act with that number again. Absent when the reader may not. */
  onJoin?: (act?: Act) => void;
}) {
  if (!leaving && !acts.length) return null;
  return (
    <ul className={css.separated}>
      {leaving > 0 && (
        <li>
          {plural(leaving, "noticia saldrá", "noticias saldrán")} de este caso
          en unos 10 minutos.{" "}
          {onJoin && (
            <button type="button" className="link" onClick={() => onJoin()}>
              Deshacer
            </button>
          )}
        </li>
      )}
      {acts.map((act) => (
        <li key={act.id}>
          Un analista lo separó de{" "}
          <Link to={{ page: "hechos", id: act.id }}>
            {actTitle(act)} ({formatWhen(act)})
          </Link>
          .{" "}
          {onJoin && (
            <button type="button" className="link" onClick={() => onJoin(act)}>
              Volver a unir
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
