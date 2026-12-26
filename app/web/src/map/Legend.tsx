import {
  FEW,
  formatCount,
  formatRate,
  MIN_REPORTS,
  NONE,
  RAMP,
  type Measure,
} from "./data.ts";
import css from "./Legend.module.css";

/** What each colour of the reports map stands for. */
export function Legend({
  cuts,
  measure,
}: {
  cuts: number[];
  measure: Measure;
}) {
  const format = measure === "rate" ? formatRate : formatCount;
  return (
    <ul className={css.legend} aria-label="Leyenda">
      {RAMP.slice(RAMP.length - 1 - cuts.length).map((colour, k) => {
        const from = format(cuts[k - 1] ?? 0);
        const to = cuts[k];
        return (
          <li key={colour}>
            <i style={{ background: `var(${colour})` }} />
            {to === undefined
              ? `${from} o más`
              : k === 0
                ? `Menos de ${format(to)}`
                : `De ${from} a menos de ${format(to)}`}
          </li>
        );
      })}
      {measure === "rate" && (
        <li>
          <i style={{ background: `var(${FEW})` }} />
          Menos de {MIN_REPORTS} denuncias
        </li>
      )}
      <li>
        <i style={{ background: `var(${NONE})` }} />
        Sin denuncias
      </li>
    </ul>
  );
}
