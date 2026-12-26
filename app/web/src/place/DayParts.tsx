import { SHIFT_NAMES } from "../../../src/news/labels.ts";
import { formatCount } from "../format.ts";
import { Source } from "../parts/Heading.tsx";
import css from "./DayParts.module.css";

const NAMES = Object.values(SHIFT_NAMES);
const HOURS = ["0 a 6 h", "6 a 12 h", "12 a 18 h", "18 a 24 h"];
/** With fewer than this, the share of a part of the day is chance. */
const ENOUGH = 20;

export type DayRow = {
  of: "prensa" | "policia";
  /** One count for each part of the day. */
  counts: number[];
};

/** How each source shares its counts among the four parts of the day. */
export function DayParts({ rows }: { rows: DayRow[] }) {
  return (
    <table className={css.parts}>
      <thead>
        <tr>
          {NAMES.map((name, at) => (
            <th key={name} scope="col">
              {name}
              <span>{HOURS[at]}</span>
            </th>
          ))}
        </tr>
      </thead>
      {rows.map((row) => (
        <Shares key={row.of} {...row} />
      ))}
    </table>
  );
}

function Shares({ of, counts }: DayRow) {
  const total = counts.reduce((a, b) => a + b, 0);
  const most = Math.max(...counts);
  const enough = total >= ENOUGH;

  return (
    <tbody data-of={of}>
      <tr>
        <th scope="rowgroup" colSpan={NAMES.length}>
          <Source of={of} />{" "}
          {enough
            ? `(${formatCount(total)})`
            : `Solo ${formatCount(total)} con hora: muy pocas para decir cuándo.`}
        </th>
      </tr>
      {enough && (
        <tr>
          {counts.map((n, at) => {
            const share = Math.round((100 * n) / total);
            return (
              <td key={NAMES[at]} data-most={n === most || undefined}>
                {share}&nbsp;%
                <i style={{ width: `${share}%` }} />
              </td>
            );
          })}
        </tr>
      )}
    </tbody>
  );
}
