import { CaseTable } from "../acts/CaseTable.tsx";
import { usePages, type Act } from "../api.ts";
import { formatDay } from "../format.ts";
import { dayAgo } from "../period.ts";
import { queryString, type Query } from "../router.ts";
import css from "./ActList.module.css";
import { Paged } from "./Paged.tsx";

/**
 * The cases, newest first. Older crimes that moved are in the order of their
 * arrest or sentence, and their rows give the day of the crime.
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
  const acts = list.pages.flatMap((p) => p.acts);
  const full = last?.acts.length === last?.page;
  return (
    <Paged
      list={list}
      full={full}
      empty={
        !acts.length && (
          <>
            <p>
              {onClear
                ? "Ningún caso cumple todos los filtros."
                : "Todavía no hay casos."}
            </p>
            {onClear && (
              <button type="button" onClick={onClear}>
                Quitar los filtros
              </button>
            )}
          </>
        )
      }
    >
      <p className={css.paper}>
        {`Impreso el ${formatDay(dayAgo(0))}. `}
        {full && `Aquí van los ${acts.length} más recientes. `}
        {acts.some((act) => act.groups.length) &&
          "Un caso sin resumen nombra a un grupo: míralo en la web, con sus fuentes."}
      </p>
      <CaseTable acts={acts} within={query.place} moved={!!query.moved} />
    </Paged>
  );
}
