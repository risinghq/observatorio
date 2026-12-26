import type { Act } from "../api.ts";
import { CaseRow } from "./CaseRow.tsx";
import css from "./CaseTable.module.css";

/** Cases one under the other, in columns where there is room for them. */
export function CaseTable({
  acts,
  within,
  moved = false,
}: {
  acts: Act[];
  /** The place the list is about, which no row repeats. */
  within?: string;
  /** Dates each row by the last arrest or sentence, not by the crime. */
  moved?: boolean;
}) {
  // A list of one district would repeat its name on every row.
  const placed = !acts.every((act) => act.ubigeo && act.ubigeo === within);
  return (
    <div className={placed ? css.table : `${css.table} ${css.unplaced}`}>
      {/* Each row names its own cells for whoever does not see the columns. */}
      <div className={css.names} aria-hidden="true">
        <span>{moved ? "Novedad" : "Fecha"}</span>
        {placed && <span>Lugar</span>}
        <span>Qué pasó</span>
        <span>Contra</span>
        <span>La prensa acusa a</span>
        <span>Noticias</span>
      </div>
      {acts.map((act) => (
        <CaseRow
          key={act.id}
          act={act}
          within={within}
          placed={placed}
          moved={moved}
        />
      ))}
    </div>
  );
}
