import { CaseTable } from "../acts/CaseTable.tsx";
import { usePages, type Act } from "../api.ts";
import { queryString, type Query } from "../router.ts";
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
  return (
    <Paged
      list={list}
      full={last?.acts.length === last?.page}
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
      <CaseTable acts={acts} within={query.place} moved={!!query.moved} />
    </Paged>
  );
}
