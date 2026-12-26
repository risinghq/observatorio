import type { CSSProperties } from "react";

import type { Victim } from "../api.ts";
import { formatDay } from "../format.ts";
import css from "./DayLine.module.css";
import { daysBetween, mondays, shareOf } from "./days.ts";

const at = (today: string, day: string): CSSProperties => ({
  insetInlineStart: `${100 * shareOf(today, day)}%`,
});

/** The dates over a column of day lines, with today marked. */
export function DayAxis({ today }: { today: string }) {
  return (
    <div className={css.axis} aria-hidden="true">
      {mondays(today)
        // A date this close to today would run into its label.
        .filter((day) => Math.abs(daysBetween(today, day)) > 4)
        .map((day) => (
          <span key={day} style={at(today, day)}>
            {formatDay(day).replace(/ de \d{4}$| \d{4}$/, "")}
          </span>
        ))}
      <b style={at(today, today)}>hoy</b>
    </div>
  );
}

/** One victim's days: when it was hit and when it needs most care. */
export function DayLine({ today, victim }: { today: string; victim: Victim }) {
  const { date, outcome, care } = victim;
  const start = shareOf(today, care.from);
  // The last day counts whole.
  const end = shareOf(today, care.to) + shareOf(today, today) / 30;
  return (
    <div className={css.line} aria-hidden="true">
      {mondays(today).map((day) => (
        <i key={day} className={css.week} style={at(today, day)} />
      ))}
      <span
        className={css.care}
        data-state={care.state}
        style={{
          insetInlineStart: `${100 * start}%`,
          width: `${100 * (end - start)}%`,
        }}
      />
      <i className={css.now} style={at(today, today)} />
      <i
        className={css.hit}
        data-threat={outcome === "otro" || undefined}
        style={at(today, date)}
      />
    </div>
  );
}

/** What the marks of a day line stand for. */
export function DayKey() {
  return (
    <ul className={css.key}>
      <li>
        <i className={css.hit} /> Ataque
      </li>
      <li>
        <i className={css.hit} data-threat /> Amenaza sin ataque
      </li>
      <li>
        <i className={css.care} data-state="ahora" /> Días de más cuidado
      </li>
      <li>
        <i className={css.care} data-state="pronto" /> Todavía no empiezan
      </li>
    </ul>
  );
}
