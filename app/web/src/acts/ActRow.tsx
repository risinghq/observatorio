import { useContext, useState } from "react";

import type { Act } from "../api.ts";
import { actTitle, formatDay } from "../format.ts";
import { Link } from "../Link.tsx";
import { placeName, PlacesContext } from "../places.ts";
import { ActDetails } from "./ActDetails.tsx";
import css from "./ActRow.module.css";
import { GroupList } from "./GroupList.tsx";

/**
 * One act in a list: what, where and who. It opens in place, so a reader checks
 * a claim without losing the list.
 */
export function ActRow({
  act,
  within,
  dated = false,
}: {
  act: Act;
  /** The place the list is about, which no row repeats. */
  within?: string;
  /** Shows the day, where no heading gives it. */
  dated?: boolean;
}) {
  const places = useContext(PlacesContext);
  const [open, setOpen] = useState(false);
  return (
    <article className={open ? `${css.act} ${css.open}` : css.act}>
      <h3>
        <button
          type="button"
          className={css.head}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <span>{actTitle(act)}</span>
          <span className={css.place}>
            {act.ubigeo
              ? placeName(places, act.ubigeo, within)
              : "Lugar no indicado"}
            {dated && `, ${formatDay(act.date)}`}
          </span>
        </button>
      </h3>
      <p className={css.summary}>{act.summary}</p>
      <GroupList groups={act.groups} />
      {open && (
        <>
          <ActDetails act={act} />
          <p className={css.link}>
            <Link to={{ page: "hechos", id: act.id }}>
              Enlace para compartir este hecho
            </Link>
          </p>
        </>
      )}
    </article>
  );
}
