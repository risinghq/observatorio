import type { Summary } from "../api.ts";
import { formatCount, plural } from "../format.ts";
import { monthName } from "../map/data.ts";
import { dayAgo, FIRST_MONTH, monthsBetween } from "../period.ts";
import css from "./GroupMonths.module.css";
import { Part } from "./Part.tsx";
import { isChange } from "./trend.ts";

/** Below this share of the other period's reading, two counts do not compare. */
const EVEN = 0.8;

/** Whether the group is more or less in the news, month by month. */
export function GroupMonths({
  summary,
  recent,
  days,
}: {
  summary: Summary;
  recent: Summary;
  /** The days `recent` covers. */
  days: number;
}) {
  const today = dayAgo(0).slice(0, 7);
  const counts = new Map(summary.months);
  const months = monthsBetween(FIRST_MONTH, today).map((month) => ({
    month,
    cases: counts.get(month) ?? 0,
  }));
  const most = Math.max(...months.map((m) => m.cases), 1);
  const older = summary.months
    .filter(([month]) => month < FIRST_MONTH)
    .reduce((sum, [, n]) => sum + n, 0);

  return (
    <Part title="Si sale más o menos en las noticias">
      <p>{trendText(recent, days)}</p>
      <ol className={css.months}>
        {months.map(({ month, cases }) => (
          <li key={month} data-unfinished={month === today || undefined}>
            <span className="visually-hidden">{monthName(month)}: </span>
            <span className={css.cases}>{formatCount(cases)}</span>
            <i
              aria-hidden="true"
              style={{ height: `${(7 * cases) / most}rem` }}
            />
            <span className={css.month} aria-hidden="true">
              {monthName(month).slice(0, 3)}
              {month.endsWith("-01") && <b>{month.slice(0, 4)}</b>}
            </span>
          </li>
        ))}
      </ol>
      <p className="muted">
        Casos por mes. El último mes está incompleto.
        {older > 0 &&
          ` Además, ${plural(older, "caso anterior", "casos anteriores")} a 2025.`}
      </p>
    </Part>
  );
}

function trendText({ total, before }: Summary, days: number): string {
  if (!before) return `${plural(total, "caso", "casos")} en ${days} días.`;
  if (!total && !before.total)
    return `Ningún caso en los últimos ${2 * days} días.`;
  const counts = `${plural(total, "caso", "casos")} en los últimos ${days} días y ${formatCount(before.total)} en los ${days} anteriores.`;
  const isEven = [before.read, before.compared].every(
    ([now, then]) => Math.min(now, then) >= EVEN * Math.max(now, then),
  );
  if (!isEven)
    return `${counts} No se pueden comparar: no leímos la misma cantidad de noticias en los dos periodos.`;
  if (!isChange(total, before.total))
    return `${counts} La diferencia puede ser casualidad.`;
  return total > before.total
    ? `${counts} Sale más en las noticias.`
    : `${counts} Sale menos en las noticias, y eso no prueba que haga menos.`;
}
