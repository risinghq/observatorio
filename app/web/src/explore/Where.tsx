import { Fragment, useContext } from "react";

import type { Count } from "../api.ts";
import { crimeName } from "../format.ts";
import { Link } from "../Link.tsx";
import { CountMap } from "../map/CountMap.tsx";
import { areaCounts, PlacesContext } from "../places.ts";
import type { Query } from "../router.ts";
import { Facet } from "./Facet.tsx";
import css from "./Where.module.css";

/** The crimes the police publish reports of, by their name there. */
const REPORTED: Record<string, string> = {
  extorsion: "Extorsión",
  robo: "Robo",
  secuestro: "Secuestro",
  estafa: "Estafa",
};
const TITLES: Record<number, string> = {
  0: "Departamentos",
  2: "Provincias",
  4: "Distritos",
};

/** Where: a map and the same counts as a list, one level below the place. */
export function Where({
  counts,
  total,
  query: { place = "", crime = "" },
  onPick,
}: {
  counts: Count[] | null;
  total: number;
  query: Query;
  onPick: (place: string) => void;
}) {
  const places = useContext(PlacesContext);
  const above = [2, 4]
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
            <b>{places.get(place)}</b>
          </>
        )}
      </nav>
      <CountMap counts={counts} total={total} place={place} onPick={onPick} />
      <Facet
        title={TITLES[Math.min(place.length, 4)]!}
        rows={areaCounts(counts ?? [], place).map(([code, count]) => ({
          value: code,
          label: places.get(code) ?? code,
          count,
        }))}
        chosen={place}
        // Letting a district go leaves its province, not the country.
        onPick={(code) => onPick(code || place.slice(0, 4))}
      />
      {REPORTED[crime] && (
        <p className={css.official}>
          <Link
            to={{
              page: "mapa",
              query: { modalidad: REPORTED[crime], lugar: place },
            }}
          >
            Comparar con las denuncias oficiales de{" "}
            {crimeName(crime).toLowerCase()}
          </Link>
        </p>
      )}
    </div>
  );
}
