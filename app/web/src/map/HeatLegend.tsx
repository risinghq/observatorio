import { formatCount } from "../format.ts";
import { NONE, RAMP } from "../map/data.ts";
import css from "./HeatLegend.module.css";

/** The numbers of acts behind each colour, in a row. */
export function HeatLegend({ cuts }: { cuts: number[] }) {
  const classes = RAMP.slice(RAMP.length - 1 - cuts.length);
  return (
    <ul className={css.legend} aria-label="Leyenda">
      <li>
        <i style={{ background: `var(${NONE})` }} />0
      </li>
      {classes.map((colour, k) => (
        <li key={colour}>
          <i style={{ background: `var(${colour})` }} />
          {range(k ? cuts[k - 1]! : 1, cuts[k])}
        </li>
      ))}
    </ul>
  );
}

function range(from: number, next?: number): string {
  if (next === undefined) return `${formatCount(from)} o más`;
  return next - 1 === from
    ? formatCount(from)
    : `${formatCount(from)} a ${formatCount(next - 1)}`;
}
