import { useContext } from "react";

import { useApi, type Act } from "../api.ts";
import { actTitle, formatDay } from "../format.ts";
import { Link } from "../Link.tsx";
import { placeName, PlacesContext } from "../places.ts";
import { ActDetails } from "./ActDetails.tsx";
import css from "./ActPage.module.css";
import { GroupList } from "./GroupList.tsx";

/** One act at its own address, for a report or a chat. */
export function ActPage({ id }: { id: number }) {
  const places = useContext(PlacesContext);
  const { data, error } = useApi<{ act: Act }>(`/acts/${id}`);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="empty">Cargando…</p>;
  const { act } = data;
  return (
    <article className={css.page}>
      <h1>{actTitle(act)}</h1>
      <p className={css.when}>
        {act.ubigeo ? placeName(places, act.ubigeo) : "Lugar no indicado"},{" "}
        {formatDay(act.date)}
      </p>
      <p>{act.summary}</p>
      <GroupList groups={act.groups} />
      <ActDetails act={act} />
      {act.ubigeo && (
        <p>
          <Link
            to={{
              page: "inicio",
              query: { crime: act.crime, place: act.ubigeo.slice(0, 4) },
            }}
          >
            Otros hechos del mismo delito en la zona
          </Link>
        </p>
      )}
    </article>
  );
}
