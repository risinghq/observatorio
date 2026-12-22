import type { ReactNode } from "react";

import type { Count } from "./api.ts";
import { FIRST_MONTH, monthRange, monthsBetween } from "./Filters.tsx";
import { formatCount, plural } from "./format.ts";
import { monthName } from "./map/data.ts";

/** One row per value, with a bar on a shared scale. */
export function Bars({
  counts,
  label,
}: {
  counts: Count[];
  label: (value: string) => ReactNode;
}) {
  const max = Math.max(1, ...counts.map(([, n]) => n));
  return (
    <ul className="bars">
      {counts.map(([value, n]) => (
        <li key={value}>
          <span>{label(value)}</span>
          <span className="num">{formatCount(n)}</span>
          <i style={{ width: `${(n / max) * 100}%` }} />
        </li>
      ))}
    </ul>
  );
}

/** Acts per month. With `onPick`, a bar chooses its month and lets it go. */
export function Months({
  counts,
  from,
  to,
  onPick,
}: {
  counts: Count[];
  from?: string;
  to?: string;
  onPick?: (range: { from: string; to: string }) => void;
}) {
  const known = counts.filter(([m]) => m >= FIRST_MONTH);
  const earlier = counts
    .filter(([m]) => m < FIRST_MONTH)
    .reduce((sum, [, n]) => sum + n, 0);
  const last = known.at(-1)?.[0];
  const months = last ? monthsBetween(known[0]![0], last) : [];
  const byMonth = new Map(known);
  const max = Math.max(1, ...byMonth.values());
  return (
    <div className="months">
      {months.length > 0 && (
        <figure style={{ maxWidth: `${Math.max(3, months.length) * 2.5}rem` }}>
          <ol>
            {months.map((month) => {
              const n = byMonth.get(month) ?? 0;
              const name = `${monthName(month)}: ${plural(n, "hecho", "hechos")}`;
              const bar = <i style={{ height: `${(n / max) * 100}%` }} />;
              const range = monthRange(month);
              const chosen = from === range.from && to === range.to;
              return (
                <li key={month} title={name}>
                  {onPick ? (
                    <button
                      type="button"
                      aria-label={name}
                      aria-pressed={chosen}
                      onClick={() =>
                        onPick(chosen ? { from: "", to: "" } : range)
                      }
                    >
                      {bar}
                    </button>
                  ) : (
                    <>
                      {bar}
                      <span className="visually-hidden">{name}</span>
                    </>
                  )}
                </li>
              );
            })}
          </ol>
          <figcaption>
            <span>{monthName(months[0]!)}</span>
            {months.length > 1 && <span>{monthName(last!)}</span>}
          </figcaption>
        </figure>
      )}
      {earlier > 0 && (
        <p className="muted">
          {plural(earlier, "hecho es", "hechos son")} de antes de 2025.
        </p>
      )}
    </div>
  );
}
