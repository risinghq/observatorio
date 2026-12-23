import { useContext } from "react";

import type { Count, Summary } from "../api.ts";
import { crimeName, formatCount, formatDay, plural } from "../format.ts";
import { areaCounts, PlacesContext } from "../places.ts";
import type { Query } from "../router.ts";
import css from "./Changes.module.css";

const SHOWN = 6;
/** Below this share of the other period's stories, a count says nothing. */
const EVEN = 0.8;
/** Fewer acts than this in both periods together show no trend. */
const ENOUGH = 10;

type Before = NonNullable<Summary["before"]>;
type Change = { label: string; filter: Query; now: number; before: number };

/** Whether the press of both periods was read about equally. */
const comparable = ({ read: [now, then] }: Before): boolean =>
  Math.min(now, then) >= EVEN * Math.max(now, then);

/** Twice what chance alone moves a count: 23 to 38 is not, 20 to 44 is. */
const isChange = ({ now, before }: Change): boolean =>
  now + before >= ENOUGH && (now - before) ** 2 > 4 * (now + before);

/** What rose or fell against the days before, beyond the usual ups and downs. */
export function Changes({
  summary,
  query,
  onPick,
}: {
  summary: Summary;
  query: Query;
  onPick: (values: Query) => void;
}) {
  const places = useContext(PlacesContext);
  const { before } = summary;
  // Nothing was read of the days before the corpus starts.
  if (!before?.read[1]) return null;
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
    ...(place.length > 4
      ? []
      : pairs(
          "place",
          areaCounts(summary.places, place),
          areaCounts(before.places, place),
          (code) => places.get(code) ?? code,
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
  const changes = counted
    .filter((c) => c.filter.crime !== "otro" && isChange(c))
    .sort((a, b) => Math.abs(b.now - b.before) - Math.abs(a.now - a.before))
    .slice(0, SHOWN);

  const days = `${formatDay(before.from)} al ${formatDay(before.to)}`;
  return (
    <section className={css.changes}>
      <h2>Qué cambió</h2>
      {comparable(before) ? (
        <>
          <p className="muted">
            Frente a los días anteriores ({days}):{" "}
            {plural(summary.total, "hecho", "hechos")}, antes{" "}
            {formatCount(before.total)}.
            {!changes.length &&
              " Ningún delito, lugar o grupo cambió más de lo habitual."}
          </p>
          <ul>
            {changes.map((c) => (
              <li key={JSON.stringify(c.filter)}>
                <button
                  type="button"
                  className="link"
                  onClick={() => onPick(c.filter)}
                >
                  {c.label}
                </button>{" "}
                {c.now > c.before ? "subió" : "bajó"} de {formatCount(c.before)}{" "}
                a <b>{formatCount(c.now)}</b>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="muted">
          Todavía no se puede comparar con los días anteriores ({days}): hay{" "}
          {plural(before.read[1], "noticia leída", "noticias leídas")} de esos
          días y {formatCount(before.read[0])} de este periodo.
        </p>
      )}
    </section>
  );
}
