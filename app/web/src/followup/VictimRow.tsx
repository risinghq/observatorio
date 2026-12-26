import { useContext } from "react";

import type { Victim } from "../api.ts";
import {
  backingName,
  crimeName,
  demandName,
  formatCount,
  formatDay,
  outcomeName,
  plural,
  targetName,
  wayName,
} from "../format.ts";
import { Link } from "../Link.tsx";
import { DayLine } from "../parts/DayLine.tsx";
import { daysBetween } from "../parts/days.ts";
import { placeName, PlacesContext } from "../places.ts";
import css from "./VictimRow.module.css";

/** One victim on its line of days. It opens to what the visit needs to know. */
export function VictimRow({
  victim,
  today,
}: {
  victim: Victim;
  today: string;
}) {
  const places = useContext(PlacesContext);
  const { company, target, crime, ubigeo, signs } = victim;
  return (
    <details className={css.victim}>
      <summary>
        <span className={css.name}>
          {company ??
            `${crimeName(crime)}, ${targetName(target ?? "otro").toLowerCase()}`}
        </span>
        <span className={css.place}>
          {ubigeo ? placeName(places, ubigeo, ubigeo.slice(0, 2)) : "Sin lugar"}
        </span>
        <span className={css.line}>
          <DayLine today={today} victim={victim} />
        </span>
        <span className={css.until}>
          <b>{untilOf(victim, today)}</b>
          {signs.includes("antes") && <span>Ya la habían atacado</span>}
          {signs.includes("nota") && <span>Le dejaron una nota</span>}
        </span>
      </summary>
      <Detail victim={victim} />
    </details>
  );
}

function Detail({ victim }: { victim: Victim }) {
  const { act, crime, outcome, date, care, threats, groups, company, earlier } =
    victim;
  return (
    <div className={css.detail}>
      <dl>
        <div>
          <dt>Qué pasó</dt>
          <dd>
            {crimeName(crime)}
            {outcome !== "otro" && `, ${outcomeName(outcome).toLowerCase()}`},
            el {formatDay(date)}
          </dd>
        </div>
        <div>
          <dt>Días de más cuidado</dt>
          <dd>
            Del {formatDay(care.from)} al {formatDay(care.to)}
          </dd>
        </div>
        {victim.amount !== null && (
          <div>
            <dt>Le piden</dt>
            <dd>{demandOf(victim)}</dd>
          </div>
        )}
        {threats.length > 0 && (
          <div>
            <dt>Cómo la amenazaron</dt>
            <dd>{threats.map(wayName).join(", ")}</dd>
          </div>
        )}
        {earlier > 0 && (
          <div>
            <dt>Antes</dt>
            <dd>{plural(earlier, "hecho anterior", "hechos anteriores")}</dd>
          </div>
        )}
        {groups.length > 0 && (
          <div>
            <dt>A quién señalan</dt>
            <dd>
              {groups
                .map(
                  (g) => `${g.name} (${backingName(g.backing).toLowerCase()})`,
                )
                .join(", ")}
            </dd>
          </div>
        )}
      </dl>
      <p className={css.links}>
        <Link to={{ page: "hechos", id: act }}>Ver el caso y sus noticias</Link>
        {company && (
          <Link
            to={{ page: "explorar", query: { company, from: "2025-01-01" } }}
          >
            Todos los casos de {company}
          </Link>
        )}
      </p>
    </div>
  );
}

function demandOf({ amount, currency, period }: Victim): string {
  const sum = `${currency === "USD" ? "US$" : "S/"} ${formatCount(amount!)}`;
  return period ? `${sum}, ${demandName(period).toLowerCase()}` : sum;
}

/** What is left of its days of care, or how long until they start. */
function untilOf({ care }: Victim, today: string): string {
  if (care.state === "despues") return `Hasta el ${formatDay(care.to)}`;
  if (care.state === "pronto") {
    const wait = daysBetween(today, care.from);
    return wait === 1 ? "Empieza mañana" : `Empieza en ${wait} días`;
  }

  const left = daysBetween(today, care.to);
  if (left === 0) return "Hoy es el último día";
  return left === 1 ? "Hasta mañana" : `Quedan ${left} días`;
}
