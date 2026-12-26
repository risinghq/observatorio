import { useContext, useState, type ReactNode } from "react";

import type { Act } from "../api.ts";
import { PickButton } from "../desk/PickButton.tsx";
import { actTitle, formatWhen } from "../format.ts";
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
  children,
}: {
  act: Act;
  /** The place the list is about, which no row repeats. */
  within?: string;
  /** Shows the day, where no heading gives it. */
  dated?: boolean;
  /** What the list adds about the act, under its summary. */
  children?: ReactNode;
}) {
  const places = useContext(PlacesContext);
  const [open, setOpen] = useState(false);
  return (
    <article className={open ? `${css.act} ${css.open}` : css.act}>
      <div className={css.top}>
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
              {dated && `, ${formatWhen(act)}`}
            </span>
          </button>
        </h3>
        <PickButton act={act} />
      </div>
      <p className={css.summary}>{act.summary}</p>
      {children}
      <div className={css.groups}>
        <GroupList groups={act.groups} />
      </div>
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
