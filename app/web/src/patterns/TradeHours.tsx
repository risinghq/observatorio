import { SHIFT_NAMES } from "../../../src/news/labels.ts";
import type { Patterns } from "../api.ts";
import { formatCount, tradeName } from "../format.ts";
import { Link } from "../Link.tsx";
import type { Query } from "../router.ts";
import css from "./TradeHours.module.css";

/** With fewer acts than this a row only shows chance. */
const ENOUGH = 5;
/** A row with fewer acts of a known hour gets no shade. */
const SHADED = 10;
const SHIFTS = Object.entries(SHIFT_NAMES);
const HOURS = ["0 a 5 h", "6 a 11 h", "12 a 17 h", "18 a 23 h"];

/** Each trade against the parts of the day. A cell opens its acts. */
export function TradeHours({
  read,
  shifts,
  trades,
  filters,
}: Pick<Patterns, "read" | "shifts" | "trades"> & { filters: Query }) {
  const shown = trades.filter((t) => t.acts >= ENOUGH);
  const marks = shown.some((t) => t.marked.includes(true));
  return (
    <>
      <table className={css.table}>
        <thead>
          <tr>
            <th scope="col">Oficio de la víctima</th>
            {SHIFTS.map(([shift, name], at) => (
              <th key={shift} scope="col">
                {name}
                <span>{HOURS[at]}</span>
              </th>
            ))}
            <th scope="col">Hechos</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Todas las víctimas</th>
            <Cells counts={shifts} filters={filters} />
            <td>{formatCount(read)}</td>
          </tr>
          {shown.map((t) => (
            <tr key={t.trade}>
              <th scope="row">
                <Link
                  to={{
                    page: "victimas",
                    query: { ...filters, trade: t.trade },
                  }}
                >
                  {tradeName(t.trade)}
                </Link>
              </th>
              <Cells
                counts={t.shifts}
                marked={t.marked}
                filters={{ ...filters, trade: t.trade }}
              />
              <td>{formatCount(t.acts)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">
        Más oscuro: mayor parte de los hechos de esa fila.{" "}
        {marks &&
          "Con borde: más hechos a esa hora que en los demás oficios, y es raro que sea casualidad. "}
        «Hechos» incluye los que no dicen la hora. No salen los oficios con
        menos de {ENOUGH} hechos.
      </p>
    </>
  );
}

function Cells({
  counts,
  marked,
  filters,
}: {
  counts: number[];
  marked?: boolean[];
  filters: Query;
}) {
  const total = counts.reduce((a, b) => a + b, 0);
  return SHIFTS.map(([shift], at) => {
    const acts = counts[at]!;
    const share = total < SHADED ? 0 : Math.round((100 * acts) / total);
    return (
      <td
        key={shift}
        className={marked?.[at] ? css.marked : undefined}
        style={{
          background: `color-mix(in oklab, var(--chart) ${share}%, transparent)`,
        }}
      >
        {acts ? (
          <Link to={{ page: "explorar", query: { ...filters, shift } }}>
            {formatCount(acts)}
          </Link>
        ) : (
          0
        )}
      </td>
    );
  });
}
