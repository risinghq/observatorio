import { formatDay } from "./format.ts";
import type { Query } from "./router.ts";

/** The corpus starts here (docs/news.md). */
export const FIRST_MONTH = "2025-01";

/** Peru keeps UTC-5 all year. */
const LIMA = 5 * 3_600_000;

/** The day in Peru, some days ago. */
export const dayAgo = (days: number): string =>
  new Date(Date.now() - LIMA - days * 86_400_000).toISOString().slice(0, 10);

export function monthsBetween(first: string, last: string): string[] {
  const out: string[] = [];
  for (let m = first; m <= last;) {
    out.push(m);
    const [year, month] = m.split("-").map(Number) as [number, number];
    m =
      month === 12
        ? `${year + 1}-01`
        : `${year}-${String(month + 1).padStart(2, "0")}`;
  }
  return out;
}

export type Range = { from: string; to: string };

export function monthRange(month: string): Range {
  const [year, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${last}` };
}

const MONTH = new Intl.DateTimeFormat("es-PE", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** "noviembre de 2026" when the days are a whole month. */
export function rangeName({ from, to }: Range): string {
  const month = from.slice(0, 7);
  if (from && to === monthRange(month).to && from.endsWith("-01"))
    return MONTH.format(new Date(from));
  if (!to) return `Desde el ${formatDay(from)}`;
  if (!from) return `Hasta el ${formatDay(to)}`;
  return `${formatDay(from)} al ${formatDay(to)}`;
}

/** The days the query covers.An empty end is open. */
export const periodRange = ({ days, from = "", to = "" }: Query): Range => ({
  from: days ? dayAgo(Number(days)) : from,
  to,
});

/** What the query needs to cover a range, or any day at all. */
export const setRange = ({ from, to } = { from: "", to: "" }): Query => ({
  days: "",
  from,
  to,
});
