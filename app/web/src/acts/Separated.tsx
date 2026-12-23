import type { Act } from "../api.ts";
import { actTitle, formatWhen } from "../format.ts";
import { Link } from "../Link.tsx";
import css from "./Separated.module.css";

/** The cases an analyst took out of this one, each with its way back. */
export function Separated({
  acts,
  onJoin,
}: {
  acts: Act[];
  /** Joins the two again. Absent when the reader may not. */
  onJoin?: (act: Act) => void;
}) {
  if (!acts.length) return null;
  return (
    <ul className={css.separated}>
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
