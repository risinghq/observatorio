import type { Patterns } from "../api.ts";
import { demandName, formatCount } from "../format.ts";
import { Link } from "../Link.tsx";
import type { Query } from "../router.ts";
import css from "./Demands.module.css";

/** With fewer cases than this the middle amount only shows chance. */
const ENOUGH = 20;

/** What extortionists ask for, by how often they ask. */
export function Demands({
  demands,
  filters,
}: {
  demands: Patterns["attacks"]["demands"];
  filters: Query;
}) {
  return (
    <table className={css.table}>
      <thead>
        <tr>
          <th scope="col">Forma de pago</th>
          <th scope="col">Lo usual</th>
          <th scope="col">Casos</th>
        </tr>
      </thead>
      <tbody>
        {demands.map(({ period, acts, quarters: [low, middle, high] }) => (
          <tr key={period}>
            <th scope="row">{demandName(period)}</th>
            <td>
              {acts < ENOUGH ? (
                "Pocos casos"
              ) : (
                <>
                  S/ {formatCount(middle)}
                  <small>
                    de {formatCount(low)} a {formatCount(high)}
                  </small>
                </>
              )}
            </td>
            <td>
              <Link
                to={{ page: "explorar", query: { ...filters, demand: period } }}
              >
                {formatCount(acts)}
              </Link>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
