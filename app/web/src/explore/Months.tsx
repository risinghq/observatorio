import { useCallback } from "react";

import { useApi, type Count, type Status } from "../api.ts";
import { formatCount, formatDay, plural } from "../format.ts";
import { monthName } from "../map/data.ts";
import { Source } from "../parts/Heading.tsx";
import {
  dayAgo,
  FIRST_MONTH,
  monthRange,
  monthsBetween,
  periodRange,
  setRange,
} from "../period.ts";
import type { Query } from "../router.ts";
import css from "./Months.module.css";

/** Acts per month. A bar chooses its month, and lets it go. */
export function Months({
  counts,
  query,
  onPick,
}: {
  counts: Count[];
  query: Query;
  onPick: (values: Query) => void;
}) {
  // A narrow screen starts at the latest months and scrolls back.
  const latest = useCallback((list: HTMLOListElement | null) => {
    list?.scrollTo({ left: list.scrollWidth });
  }, []);
  const { from, to } = periodRange(query);
  const byMonth = new Map(counts);
  const months = monthsBetween(FIRST_MONTH, dayAgo(0).slice(0, 7));
  const max = Math.max(1, ...months.map((m) => byMonth.get(m) ?? 0));
  return (
    <figure className={css.months}>
      <header className={css.head}>
        <h2>Casos por mes</h2>
        <Source of="prensa" />
      </header>
      <ol ref={latest}>
        {months.map((month, i) => {
          const n = byMonth.get(month) ?? 0;
          const range = monthRange(month);
          const chosen = !query.days && from === range.from && to === range.to;
          const inside =
            (!from || range.to >= from) && (!to || range.from <= to);
          const [name, year] = monthName(month).split(" ");
          return (
            <li key={month}>
              <button
                type="button"
                className={inside ? css.inside : undefined}
                aria-label={`${monthName(month)}: ${plural(n, "caso", "casos")}`}
                title={`${monthName(month)}: ${plural(n, "caso", "casos")}`}
                aria-pressed={chosen}
                onClick={() => onPick(setRange(chosen ? undefined : range))}
              >
                <span className={css.bar}>
                  <i style={{ height: `${(n / max) * 100}%` }} />
                </span>
                <span>{name}</span>
                <span className={css.year}>
                  {(i === 0 || month.endsWith("-01")) && year}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <Coverage />
    </figure>
  );
}

/** How far the news reaches, so nobody reads a gap as calm. */
function Coverage() {
  const { data } = useApi<Status>("/status");
  if (!data?.latest) return null;
  return (
    <figcaption className="muted">
      Noticias hasta el {formatDay(data.latest)}.
      {data.waiting > 0 &&
        ` Faltan analizar ${formatCount(data.waiting)}: los meses pasados todavía muestran menos casos de los que hubo.`}
    </figcaption>
  );
}
