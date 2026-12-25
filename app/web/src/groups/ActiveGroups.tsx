import { useContext } from "react";

import type { GroupTrends } from "../api.ts";
import { isChange } from "../explore/changes.ts";
import { crimeName, formatCount } from "../format.ts";
import { Link } from "../Link.tsx";
import { placeName, PlacesContext } from "../places.ts";
import type { Place } from "../router.ts";
import css from "./ActiveGroups.module.css";

type Counts = { now: number; before: number };

/** The known groups the press accuses most, beside the days before. */
export function ActiveGroups({
  groups,
  acts,
}: {
  groups: GroupTrends["active"];
  acts: (group: number) => Place;
}) {
  const places = useContext(PlacesContext);
  const moved = groups.some(
    (g) => isChange(g) || (g.family && isChange(g.family)),
  );
  return (
    <section className={css.groups}>
      <h2>Grupos conocidos más señalados</h2>
      <p className="muted">
        Decimos que un grupo sube o baja solo cuando la diferencia es mayor de
        lo que daría la casualidad.
        {groups.length > 0 &&
          !moved &&
          " En este periodo, ninguno pasa esa prueba."}
      </p>
      {groups.length === 0 ? (
        <p>Ningún grupo conocido tiene dos hechos o más.</p>
      ) : (
        <table className={css.table}>
          <thead>
            <tr>
              <th scope="col">Grupo</th>
              <th scope="col">Antes</th>
              <th scope="col">Ahora</th>
              <th scope="col">Cambio</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.id}>
                <th scope="row">
                  <Link to={acts(g.id)}>{g.name}</Link>
                  <p className="muted">
                    {crimeName(g.crime)}
                    {g.place && `, ${placeName(places, g.place)}`}
                  </p>
                  {g.family && g.family.now > g.now && (
                    <p className="muted">
                      Con los grupos que llevan su nombre:{" "}
                      {formatCount(g.family.before)} antes,{" "}
                      {formatCount(g.family.now)} ahora
                      {isChange(g.family) && ` (${direction(g.family)})`}
                    </p>
                  )}
                </th>
                <td>{formatCount(g.before)}</td>
                <td>{formatCount(g.now)}</td>
                <td>{isChange(g) ? <b>{direction(g)}</b> : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

const direction = ({ now, before }: Counts): string =>
  now > before ? "sube" : "baja";
