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
  const count = summary && summary.total;
  return [
    count === null ? "Casos" : countWord(count),
    moved && (count === 0 || count === 1 ? "anterior" : "anteriores"),
    crime && `de ${crimeName(crime).toLowerCase()}`,
    organisedOnly(query) && "de crimen organizado",
    moved && "con novedades",
    place && `en ${placeName(places, place)}`,
    group && groupText(query, info),
    q && `con «${q}»`,
  ]
    .filter(Boolean)
    .join(" ");
}

function countWord(count: number): string {
  if (!count) return "Ningún caso";
  return `${formatCount(count)} ${count === 1 ? "caso" : "casos"}`;
}

/** Whether the list leaves out the cases that only mention the group. */
export const accusedOnly = ({ accused, backing }: Query) =>
  !!(accused || backing);

function groupText(query: Query, info: GroupInfo | null): string {
  if (query.group === "any") return "con algún grupo";
  const name = info?.group.name ?? "este grupo";
  if (accusedOnly(query)) return `en que la prensa acusa a ${name}`;
  return query.family
    ? `con ${name} y los que llevan su nombre`
    : `en que aparece ${name}`;
}

/** "Últimos 180 días", or nothing when every day counts. */
export function periodText({ days, from = "", to = "" }: Query): string {
  if (days === "365") return "Últimos 12 meses";
  if (days) return `Últimos ${days} días`;
  return from || to ? rangeName({ from, to }) : "";
}

export const everyDay = `Desde ${monthName(FIRST_MONTH)}`;
