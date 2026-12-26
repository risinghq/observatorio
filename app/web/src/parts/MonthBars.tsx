import type { CSSProperties } from "react";

import { formatCount } from "../format.ts";
import { monthName } from "../map/data.ts";
import css from "./MonthBars.module.css";

/** Counts month by month, the last `recent` of them stronger. */
export function MonthBars({
  of,
  months,
  counts,
  recent,
}: {
  /** Who counts, which sets the colour. */
  of: "prensa" | "policia";
  months: string[];
  counts: number[];
  recent: number;
}) {
  const most = Math.max(...counts);
  const peak = counts.indexOf(most);
  // Room over the highest bar for its figure.
  const height = (n: number): CSSProperties => ({
    height: `${(85 * n) / (most || 1)}%`,
  });

  return (
    <figure className={css.chart}>
      <ul className={css.bars} data-of={of}>
        {counts.map((n, at) => (
          <li
            key={months[at]}
            style={height(n)}
            data-recent={at >= counts.length - recent || undefined}
            title={`${monthName(months[at]!)}: ${formatCount(n)}`}
          >
            {at === peak || at === counts.length - 1 ? (
              <b>
                <span className="visually-hidden">
                  {monthName(months[at]!)}:{" "}
                </span>
                {formatCount(n)}
              </b>
            ) : (
              <span className="visually-hidden">
                {monthName(months[at]!)}: {formatCount(n)}
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className={css.ends} aria-hidden="true">
        <span>{monthName(months[0]!)}</span>
        <span>{monthName(months.at(-1)!)}</span>
      </p>
    </figure>
  );
}
