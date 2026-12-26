import { formatDay } from "../format.ts";
import { dayAgo } from "../period.ts";
import css from "./PaperDate.module.css";

/** The day a sheet was printed, since "hoy" and "6 meses" count from it. */
export function PaperDate() {
  return (
    <p className={css.date}>Observatorio. Impreso el {formatDay(dayAgo(0))}</p>
  );
}
