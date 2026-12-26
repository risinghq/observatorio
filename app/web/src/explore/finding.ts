import type { GroupInfo, Summary } from "../api.ts";
import { crimeName, formatCount } from "../format.ts";
import { monthName } from "../map/data.ts";
import { FIRST_MONTH, rangeName } from "../period.ts";
import { placeName, type Places } from "../places.ts";
import type { Query } from "../router.ts";

/** Whether the count leaves common crimes out. */
export const organisedOnly = ({ todo, crime, group, q, hechos }: Query) =>
  !(todo || crime || group || q || hechos);

/**
 * What the list holds, in one sentence: "312 casos de extorsión en Comas". The
 * filters it has no words for are among the chosen ones, below it.
 */
export function finding(
  query: Query,
  info: GroupInfo | null,
  /** Null while it counts: the sentence then goes without its number. */
  summary: Summary | null,
  places: Places,
): string {
  const { crime, group, place, q, moved } = query;
  const count = summary && attributed(query, summary);
  return [
    count === null ? "Casos" : countWord(count),
    moved && (count === 0 || count === 1 ? "anterior" : "anteriores"),
    crime && `de ${crimeName(crime).toLowerCase()}`,
    organisedOnly(query) && "de crimen organizado",
    moved && "con novedades",
    group && groupText(query, info),
    q && `con «${q}»`,
    place && `en ${placeName(places, place)}`,
  ]
    .filter(Boolean)
    .join(" ");
}

/** A group counts what the press says it did, not where it is only named. */
function attributed(query: Query, summary: Summary): number {
  const own = !query.family && chosenGroup(query, summary);
  return own ? own.acts : summary.total;
}

export const chosenGroup = ({ group }: Query, { groups }: Summary) =>
  groups.find((g) => g.id === Number(group));

function countWord(count: number): string {
  if (!count) return "Ningún caso";
  return `${formatCount(count)} ${count === 1 ? "caso" : "casos"}`;
}

function groupText({ group, family }: Query, info: GroupInfo | null): string {
  if (group === "any") return "que nombran a un grupo";
  const name = info?.group.name ?? "este grupo";
  return family
    ? `con ${name} y los que llevan su nombre`
    : `que la prensa atribuye a ${name}`;
}

/** "Últimos 180 días", or nothing when every day counts. */
export function periodText({ days, from = "", to = "" }: Query): string {
  if (days === "365") return "Últimos 12 meses";
  if (days) return `Últimos ${days} días`;
  return from || to ? rangeName({ from, to }) : "";
}

export const everyDay = `Desde ${monthName(FIRST_MONTH)}`;
