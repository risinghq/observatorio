import { useContext, useState } from "react";

import type { GroupTrends } from "../api.ts";
import { crimeName, formatDay, plural } from "../format.ts";
import { Link } from "../Link.tsx";
import { placeName, PlacesContext } from "../places.ts";
import type { Place } from "../router.ts";
import css from "./NewGroups.module.css";

/** Few enough that the known groups below stay in sight. */
const SHOWN = 8;

/** The names the press had never given before the period. */
export function NewGroups({
  groups,
  acts,
}: {
  groups: GroupTrends["fresh"];
  acts: (group: number) => Place;
}) {
  const places = useContext(PlacesContext);
  const [all, setAll] = useState(false);
  const shown = all ? groups : groups.slice(0, SHOWN);
  return (
    <section className={css.groups}>
      <h2>Nombres nuevos</h2>
      <p className="muted">
        Antes de este periodo no aparecían en ninguna noticia que tengamos. Un
        nombre nuevo puede ser otra forma de llamar a un grupo conocido.
      </p>
      {groups.length === 0 ? (
        <p>Ningún nombre nuevo tiene dos hechos o más.</p>
      ) : (
        <ul className={css.list}>
          {shown.map((g) => (
            <li key={g.id}>
              <Link to={acts(g.id)}>{g.name}</Link>
              <p>
                {plural(g.acts, "hecho", "hechos")}, sobre todo{" "}
                {crimeName(g.crime).toLowerCase()}
                {g.place && ` en ${placeName(places, g.place)}`}. El último, el{" "}
                {formatDay(g.last)}.
              </p>
              <p className="muted">
                {g.from.length > 0 &&
                  `Lleva el nombre de ${g.from.map((f) => f.name).join(" y ")}. `}
                {g.official
                  ? "Lo señala una fuente oficial."
                  : "Solo lo señala la prensa."}
              </p>
            </li>
          ))}
        </ul>
      )}
      {shown.length < groups.length && (
        <button type="button" className="link" onClick={() => setAll(true)}>
          Ver los {groups.length} nombres nuevos
        </button>
      )}
    </section>
  );
}
