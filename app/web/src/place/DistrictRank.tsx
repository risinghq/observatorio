import { useContext, useState, type ReactNode } from "react";

import { formatCount } from "../format.ts";
import { Link } from "../Link.tsx";
import { areaName, placeName, PlacesContext, type Places } from "../places.ts";
import type { Query } from "../router.ts";
import css from "./DistrictRank.module.css";

const FIRST = 10;

export type Ranked = {
  ubigeo: string;
  count: number;
  about?: ReactNode;
};

/** The districts of a place in order. Each opens its own page. */
export function DistrictRank({
  districts,
  place,
  ver,
}: {
  districts: Ranked[];
  place: string;
  ver: Query["ver"];
}) {
  const places = useContext(PlacesContext);
  const [all, setAll] = useState(false);
  const shown = all ? districts : districts.slice(0, FIRST);
  const left = districts.length - shown.length;

  return (
    <>
      <ol className={css.rank}>
        {shown.map(({ ubigeo, count, about }) => (
          <li key={ubigeo}>
            <Link
              to={{
                page: "lugares",
                query: { place: ubigeo, ...(ver && { ver }) },
              }}
            >
              {districtName(places, ubigeo, place)}
            </Link>
            <span className={css.figure}>{formatCount(count)}</span>
            {about && <span className={css.about}>{about}</span>}
          </li>
        ))}
      </ol>
      {left > 0 && (
        <button type="button" className="link" onClick={() => setAll(true)}>
          Ver {formatCount(left)} distritos más
        </button>
      )}
    </>
  );
}

/** The name with the places above it, or with its kind when those say nothing. */
function districtName(places: Places, ubigeo: string, within: string): string {
  const name = placeName(places, ubigeo, within);
  return name === places.get(ubigeo) ? areaName(places, ubigeo) : name;
}
