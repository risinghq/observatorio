import { useState } from "react";

import type { ActSource } from "../api.ts";
import { formatDay, plural } from "../format.ts";
import { Link } from "../Link.tsx";
import css from "./SourceList.module.css";

const FIRST = 3;
/** The best known cases hold over a thousand stories. */
const MORE = 50;

/** Stories, each with who published it, when, and why it is in the case. */
export function SourceList({
  sources,
  onTakeOut,
}: {
  sources: ActSource[];
  /** Takes stories out of the case. Absent when the reader may not. */
  onTakeOut?: (incidents: number[]) => void;
}) {
  const [shown, setShown] = useState(FIRST);
  const left = sources.length - shown;
  return (
    <>
      <ul className={css.sources}>
        {sources.slice(0, shown).map((s) => (
          <li key={s.incident}>
            <Link to={{ page: "noticias", id: s.id }}>{s.title}</Link>
            <p className="muted">
              {s.outlet}, {formatDay(s.published)} ·{" "}
              <a href={s.url} target="_blank" rel="noreferrer">
                Ver en el medio
              </a>
            </p>
            <Joined source={s} />
            {onTakeOut && (
              <button
                type="button"
                className="link"
                aria-label={`No es de este caso: ${s.title}`}
                onClick={() => onTakeOut([s.incident])}
              >
                No es de este caso
              </button>
            )}
          </li>
        ))}
      </ul>
      {left > 0 && (
        <button
          type="button"
          className={`link ${css.more}`}
          onClick={() => setShown(shown + MORE)}
        >
          Ver {plural(Math.min(left, MORE), "noticia", "noticias")} más
        </button>
      )}
    </>
  );
}

/** Why the story is in this case. The one that opened it needs no reason. */
function Joined({ source: { how, why, sure } }: { source: ActSource }) {
  switch (how) {
    case "nuevo":
      return null;
    case "palabras":
      return (
        <p className="muted">Unida porque cuenta lo mismo que otra noticia.</p>
      );
    case "analista":
      return <p className="muted">La puso aquí un analista.</p>;
    case "modelo":
      return (
        <p className="muted">
          {sure ? "Unida por IA" : "Unida por IA, con dudas"}
          {why && `: ${why}`}
        </p>
      );
  }
}
