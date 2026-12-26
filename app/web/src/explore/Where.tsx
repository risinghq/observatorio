import { Fragment, useContext } from "react";

import type { Count } from "../api.ts";
import { plural } from "../format.ts";
import { Link } from "../Link.tsx";
import {
  areaCounts,
  areaName,
  placeInView,
  placeName,
  PlacesContext,
} from "../places.ts";
import type { Query } from "../router.ts";
import { Facet } from "./Facet.tsx";
import css from "./Where.module.css";

/** What the list holds, by the digits of the place in view. */
const LEVELS: Record<number, { title: string; one: string }> = {
  0: { title: "Departamentos", one: "el departamento" },
  2: { title: "Provincias", one: "la provincia" },
  4: { title: "Distritos", one: "el distrito" },
};

/** Where: the acts in each part of the place. */
export function Where({
  counts,
  total,
  query,
  onPick,
}: {
  counts: Count[];
  /** The acts behind `counts`, with those whose place nobody states. */
  total: number;
  query: Query;
  onPick: (place: string) => void;
}) {
  const places = useContext(PlacesContext);
  const { place = "" } = query;
  const level = LEVELS[placeInView(place).split(",")[0]!.length]!;
  const areas = areaCounts(counts, place);
  const unplaced = total - areas.reduce((sum, [, n]) => sum + n, 0);
  const above = place.includes(",")
    ? []
    : [2, 4]
        .filter((digits) => digits < place.length)
        .map((digits) => place.slice(0, digits));
  return (
    <div className={css.where}>
      <nav className={css.path} aria-label="Lugar">
        {place ? (
          <button type="button" className="link" onClick={() => onPick("")}>
            Perú
          </button>
        ) : (
          <b>Perú</b>
        )}
        {above.map((code) => (
          <Fragment key={code}>
            <span aria-hidden="true">›</span>
            <button type="button" className="link" onClick={() => onPick(code)}>
              {places.get(code)}
            </button>
          </Fragment>
        ))}
        {place && (
          <>
            <span aria-hidden="true">›</span>
            <b>{places.get(place) ?? placeName(places, place)}</b>
          </>
        )}
      </nav>
      <Facet
        title={level.title}
        rows={areas.map(([code, count]) => ({
          value: code,
          label: areaName(places, code),
          count,
        }))}
        chosen={place}
        // Letting a district go leaves its province, not the country.
        onPick={(code) => onPick(code || placeInView(place))}
      />
      {unplaced > 0 && (
        <p className={css.aside}>
          {plural(unplaced, "hecho", "hechos")} sin contar aquí: la noticia no
          dice {level.one}.
        </p>
      )}
      <p className={css.aside}>
        <Link to={{ page: "donde", query }}>Dónde puede repetirse</Link>
      </p>
      <p className={css.aside}>
        <Link to={{ page: "victimas", query }}>Víctimas y horas</Link>
      </p>
      <p className={css.aside}>
        <Link to={{ page: "cobertura", query: { place: place.slice(0, 2) } }}>
          Cuánto cubre la prensa
        </Link>
      </p>
    </div>
  );
}
