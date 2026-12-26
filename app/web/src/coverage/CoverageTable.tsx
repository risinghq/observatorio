import { useContext } from "react";

import { formatCount } from "../format.ts";
import { Link } from "../Link.tsx";
import { PlacesContext } from "../places.ts";
import type { Coverage } from "./coverage.ts";
import css from "./CoverageTable.module.css";

/** One row for each place. A department opens its provinces, and a province its own page. */
export function CoverageTable({
  parts,
  years,
}: {
  parts: Coverage[];
  years: { official: number; news: number };
}) {
  const places = useContext(PlacesContext);
  const records = parts.some((p) => p.records !== null);
  return (
    <table className={css.table}>
      <thead>
        <tr>
          <th scope="col">Lugar</th>
          <th scope="col">Por cada 100</th>
          <th scope="col">Noticias {years.news}</th>
          <th scope="col">Oficial {years.official}</th>
          {records && <th scope="col">Sinadef {years.news}</th>}
        </tr>
      </thead>
      <tbody>
        {parts.map((p) => (
          <tr key={p.place}>
            <th scope="row">
              <Link
                to={{
                  page: p.place.length === 2 ? "cobertura" : "lugares",
                  query: { place: p.place },
                }}
              >
                {places.get(p.place) ?? p.place}
              </Link>
            </th>
            <td className={css.share}>
              {p.share === null ? (
                <span className="muted">pocos</span>
              ) : (
                <>
                  {formatCount(p.share)}
                  <i style={{ width: `${Math.min(p.share, 100)}%` }} />
                </>
              )}
            </td>
            <td>{formatCount(p.told)}</td>
            <td>{formatCount(p.official)}</td>
            {records && <td>{formatCount(p.records ?? 0)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
