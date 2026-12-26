import type { Count, Summary } from "../api.ts";
import { crimeName } from "../format.ts";
import { areaCounts, areaName, isDistrict, type Places } from "../places.ts";
import type { Query } from "../router.ts";

const SHOWN = 6;
/** Below this share of the other period's work, a count says nothing. */
const EVEN = 0.8;
/** Fewer acts than this in both periods together show no trend. */
const ENOUGH = 10;

export type Before = NonNullable<Summary["before"]>;
type Change = { label: string; filter: Query; now: number; before: number };

const even = ([now, then]: [number, number]): boolean =>
  then > 0 && Math.min(now, then) >= EVEN * Math.max(now, then);

/** Whether the press of both periods was read about equally. */
export const evenlyRead = ({ read }: Before): boolean => even(read);

/** Whether the counts of both periods can be set side by side. */
export const comparable = (before: Before): boolean =>
  evenlyRead(before) && even(before.compared);

/** Twice what chance alone moves a count: 23 to 38 is not, 20 to 44 is. */
export const isChange = ({
  now,
  before,
}: Pick<Change, "now" | "before">): boolean =>
  now + before >= ENOUGH && (now - before) ** 2 > 4 * (now + before);

/** What rose or fell against the days before, the largest move first. */
export function changesOf(
  summary: Summary,
  before: Before,
  query: Query,
  places: Places,
): Change[] {
  const place = query.place ?? "";
  const pairs = (
    filter: string,
    now: Count[],
    then: Count[],
    name: (value: string) => string,
  ): Change[] => {
    const [a, b] = [new Map(now), new Map(then)];
    return [...new Set([...a.keys(), ...b.keys()])].map((value) => ({
      label: name(value),
      filter: { [filter]: value },
      now: a.get(value) ?? 0,
      before: b.get(value) ?? 0,
    }));
  };
  const counted: Change[] = [
    ...(query.crime
      ? []
      : pairs("crime", summary.crimes, before.crimes, crimeName)),
    ...(isDistrict(place)
      ? []
      : pairs(
          "place",
          areaCounts(summary.places, place),
          areaCounts(before.places, place),
          (code) => areaName(places, code),
        )),
    ...(query.group
      ? []
      : before.groups.map((g) => ({
          label: g.name,
          filter: { group: String(g.id) },
          now: g.now,
          before: g.before,
        }))),
  ];
  return counted
    .filter((c) => c.filter.crime !== "otro" && isChange(c))
    .sort((a, b) => Math.abs(b.now - b.before) - Math.abs(a.now - a.before))
    .slice(0, SHOWN);
}
