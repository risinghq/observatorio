import { useContext } from "react";

import type { Summary } from "../api.ts";
import { formatCount, formatDay, plural } from "../format.ts";
import { PlacesContext } from "../places.ts";
import type { Query } from "../router.ts";
import css from "./Changes.module.css";
import { changesOf, comparable, evenlyRead, isChange } from "./changes.ts";

/** What rose or fell against the days before, beyond the usual ups and downs. */
export function Changes({
  summary,
  query,
  onPick,
}: {
  summary: Summary;
  query: Query;
  onPick: (values: Query) => void;
}) {
  const places = useContext(PlacesContext);
  const { before } = summary;
  // Nothing was read of the days before the corpus starts.
  if (!before?.read[1]) return null;
  const changes = changesOf(summary, before, query, places);
  const total = { now: summary.total, before: before.total };
  const days = `${formatDay(before.from)} al ${formatDay(before.to)}`;
  return (
    <section className={css.changes}>
      <h2>Qué cambió</h2>
      {comparable(before) ? (
        <>
          <p className="muted">
            Frente a los días anteriores ({days}):{" "}
            {plural(summary.total, "hecho", "hechos")}, antes{" "}
            {formatCount(before.total)} con el mismo tiempo de noticias.
            {total.now !== total.before &&
              !isChange(total) &&
              " Esa diferencia en el total puede ser casualidad."}
            {!changes.length &&
              " Ningún delito, lugar o grupo cambió más de lo habitual."}{" "}
            {changes.some((c) => c.now < c.before) &&
              "Una baja puede ser de la prensa y no del delito: en semanas de lluvias o elecciones publica menos crímenes."}
          </p>
          <ul>
            {changes.map((c) => (
              <li key={JSON.stringify(c.filter)}>
                <button
                  type="button"
                  className="link"
                  onClick={() => onPick(c.filter)}
                >
                  {c.label}
                </button>{" "}
                {c.now > c.before ? "subió" : "bajó"} de {formatCount(c.before)}{" "}
                a <b>{formatCount(c.now)}</b>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="muted">
          Todavía no se puede comparar con los días anteriores ({days}):{" "}
          {evenlyRead(before)
            ? "falta revisar si varias noticias cuentan el mismo hecho."
            : `hay ${plural(before.read[1], "noticia leída", "noticias leídas")} de esos días y ${formatCount(before.read[0])} de este periodo.`}
        </p>
      )}
    </section>
  );
}
