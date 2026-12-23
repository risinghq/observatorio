import { ActRow } from "../acts/ActRow.tsx";
import { usePages, type Act } from "../api.ts";
import { formatDay } from "../format.ts";
import { dayAgo } from "../period.ts";
import { queryString, type Query } from "../router.ts";
import css from "./ActList.module.css";
import { Paged } from "./Paged.tsx";

/** The acts, newest first, under the day of each. */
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
    (a) => a.date.slice(0, 10),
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
          <h2 className={css.name}>{dayName(day)}</h2>
          {acts.map((a) => (
            <ActRow key={a.id} act={a} within={query.place} />
          ))}
        </section>
      ))}
    </Paged>
  );
}

const dayName = (day: string): string =>
  day === dayAgo(0) ? "Hoy" : day === dayAgo(1) ? "Ayer" : formatDay(day);
