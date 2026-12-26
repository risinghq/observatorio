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
  return (
    <div className={css.table}>
      {/* Each row names its own cells for whoever does not see the columns. */}
      <div className={css.names} aria-hidden="true">
        <span>{moved ? "Novedad" : "Fecha"}</span>
        <span>Lugar</span>
        <span>Qué pasó</span>
        <span>Contra</span>
        <span>La prensa acusa a</span>
        <span>Noticias</span>
      </div>
      {acts.map((act) => (
        <CaseRow key={act.id} act={act} within={within} moved={moved} />
      ))}
    </div>
  );
}
