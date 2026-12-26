import type { ReactNode } from "react";

import type { Victim } from "../api.ts";
import { formatCount } from "../format.ts";
import { DayAxis } from "../parts/DayLine.tsx";
import css from "./Roster.module.css";
import { VictimRow } from "./VictimRow.tsx";

/** Victims under one axis of days. Its children are the lists. */
export function Roster({
  today,
  children,
}: {
  today: string;
  children: ReactNode;
}) {
  return (
    <div className={css.roster}>
      <div className={css.axis}>
        <DayAxis today={today} />
      </div>
      {children}
    </div>
  );
}

export function VictimList({
  title,
  victims,
  today,
}: {
  title?: string;
  victims: Victim[];
  today: string;
}) {
  if (!victims.length) return null;
  return (
    <section>
      {title && (
        <h2 className={css.title}>
          {title} <span>{formatCount(victims.length)}</span>
        </h2>
      )}
      <ul>
        {victims.map((victim) => (
          <li key={`${victim.act} ${victim.company}`}>
            <VictimRow victim={victim} today={today} />
          </li>
        ))}
      </ul>
    </section>
  );
}
