import type { ReactNode } from "react";

import css from "./HourStrip.module.css";

export type Lane = {
  name: string;
  /** Hours of the day, from 0 to 24. An evening may end at 24. */
  from: number;
  to: number;
  /** What the hours hold, said beside them. */
  share: string;
};

/** The strip runs from noon to noon, so no night is cut in two. */
const START = 12;
const TICKS = [12, 18, 0, 6, 12];

const share = (hours: number): string => `${(100 * hours) / 24}%`;

const clock = (hour: number): string =>
  `${String(hour % 24).padStart(2, "0")}:00`;

/** The hours to watch for each kind of target, over one day. */
export function HourStrip({
  lanes,
  children,
}: {
  lanes: Lane[];
  children?: ReactNode;
}) {
  return (
    <figure className={css.strip}>
      <div className={css.ticks} aria-hidden="true">
        {TICKS.map((hour, at) => (
          <span key={at} style={{ insetInlineStart: share(6 * at) }}>
            {clock(hour)}
          </span>
        ))}
      </div>
      <dl>
        {lanes.map(({ name, from, to, share: said }) => (
          <div key={name} className={css.lane}>
            <dt>{name}</dt>
            <dd className={css.day}>
              <span
                className={css.hours}
                style={{
                  insetInlineStart: share((from - START + 24) % 24),
                  width: share(to - from),
                }}
              />
            </dd>
            <dd className={css.said}>
              <b>
                {clock(from)} a {clock(to)}
              </b>{" "}
              {said}
            </dd>
          </div>
        ))}
      </dl>
      {children && <figcaption>{children}</figcaption>}
    </figure>
  );
}
