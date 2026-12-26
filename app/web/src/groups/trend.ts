import type { GroupTrends } from "../api.ts";
import { monthName } from "../map/data.ts";
import { FIRST_MONTH } from "../period.ts";

export type NewGroup = GroupTrends["fresh"][number];
export type KnownGroup = GroupTrends["active"][number];

/** Fewer cases than these say nothing about a change. */
const ENOUGH = 10;

/** Whether two counts differ by more than twice what chance gives. */
export const isChange = (now: number, before: number): boolean =>
  now + before >= ENOUGH && (now - before) ** 2 > 4 * (now + before);

export const isRising = ({ now, before }: KnownGroup): boolean =>
  now > before && isChange(now, before);

/** The month a group was first named. The news we hold has a first month too. */
export function firstSeen(day: string): string {
  const month = day.slice(0, 7);
  return month <= FIRST_MONTH
    ? `${monthName(FIRST_MONTH)} o antes`
    : monthName(month);
}
