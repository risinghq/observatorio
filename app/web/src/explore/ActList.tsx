import { ActRow } from "../acts/ActRow.tsx";
import { usePages, type Act } from "../api.ts";
import { formatDay, formatWhen } from "../format.ts";
import { dayAgo } from "../period.ts";
import { queryString, type Query } from "../router.ts";
import css from "./ActList.module.css";
import { Paged } from "./Paged.tsx";

/**
 * The acts, newest first, under the day of each. Older crimes that moved are
 * under the day of the arrest or sentence, and their rows give the crime's.
 */
export function ActList({
  query,
  onClear,
}: {
  query: Query;
  /** Removes the filters, when there are any. */
  onClear?: () => void;
}) {
  const list = usePages<{ acts: Act[]; page: number }>(
    `/acts${queryString(query)}`,
  );
  const last = list.pages.at(-1);
  const days = Map.groupBy(
    list.pages.flatMap((p) => p.acts),
    (a) =>
      query.moved && a.moved
        ? dayName(a.moved)
        : a.dated === 2 || a.dated === 3
          ? formatWhen(a)
          : dayName(a.date),
  );
  return (
    <Paged
      list={list}
      full={last?.acts.length === last?.page}
      empty={
        days.size === 0 && (
          <>
            <p>Ningún hecho cumple todos los filtros.</p>
            {onClear && (
              <button type="button" className="link" onClick={onClear}>
                Quitar los filtros
              </button>
            )}
          </>
        )
      }
    >
      {[...days].map(([day, acts]) => (
        <section key={day} className={css.day}>
          <h2 className={css.name}>{day}</h2>
          {acts.map((a) => (
            <ActRow
              key={a.id}
              act={a}
              within={query.place}
              dated={!!query.moved || a.dated === 4}
            />
          ))}
        </section>
      ))}
    </Paged>
  );
}

function dayName(date: string): string {
  const day = date.slice(0, 10);
  if (day === dayAgo(0)) return "Hoy";
  return day === dayAgo(1) ? "Ayer" : formatDay(day);
}
