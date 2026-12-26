import type { Query } from "../router.ts";
import css from "./Chosen.module.css";

export type Choice = {
  text: string;
  /** What leaves the query without it. */
  without: Query;
};

/** The filters in force, each gone with one press. */
export function Chosen({
  choices,
  onRemove,
  onClear,
}: {
  choices: Choice[];
  onRemove: (without: Query) => void;
  onClear: () => void;
}) {
  if (!choices.length) return null;
  return (
    <ul className={css.chosen} aria-label="Filtros elegidos">
      {choices.map(({ text, without }) => (
        <li key={text}>
          <button
            type="button"
            aria-label={`Quitar ${text}`}
            onClick={() => onRemove(without)}
          >
            {text}
            <span aria-hidden="true">×</span>
          </button>
        </li>
      ))}
      {choices.length > 1 && (
        <li>
          <button type="button" className="link" onClick={onClear}>
            Quitar todo
          </button>
        </li>
      )}
    </ul>
  );
}
