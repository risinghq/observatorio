import type { ReactNode } from "react";

import { formatCount } from "../format.ts";
import { Link } from "../Link.tsx";
import type { Place } from "../router.ts";
import css from "./Bars.module.css";

export type Bar = {
  key: string;
  name: string;
  cases: number;
  /** The list of these cases. */
  to?: Place;
  /** What the row adds under its name. */
  note?: ReactNode;
  /** The colour token of the bar, where rows differ by it. */
  colour?: string;
};

/** Counts as rows that open their cases, the longest bar for the largest. */
export function Bars({
  rows,
  children,
}: {
  rows: Bar[];
  children?: ReactNode;
}) {
  const most = Math.max(...rows.map((row) => row.cases), 1);
  return (
    <div>
      {children}
      <ul className={css.bars}>
        {rows.map(({ key, name, cases, to, note, colour = "--press" }) => (
          <li key={key} className={css.row}>
            <span className={css.name}>
              {to && cases > 0 ? <Link to={to}>{name}</Link> : name}
            </span>
            <span className={css.cases}>{formatCount(cases)}</span>
            {cases > 0 && (
              <i
                aria-hidden="true"
                style={{
                  width: `${(100 * cases) / most}%`,
                  background: `var(${colour})`,
                }}
              />
            )}
            {note && <p>{note}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}
