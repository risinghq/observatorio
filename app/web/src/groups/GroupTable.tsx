import { useContext, type ReactNode } from "react";

import { Sources } from "../brief/Sources.tsx";
import { crimeName, plural } from "../format.ts";
import { Link } from "../Link.tsx";
import { placeName, PlacesContext } from "../places.ts";
import { BackingBar, backingText } from "./Backing.tsx";
import css from "./GroupTable.module.css";
import { firstSeen, type KnownGroup, type NewGroup } from "./trend.ts";

/** The names of the columns, over every list of groups of the page. */
export function GroupColumns() {
  return (
    <div className={css.columns} aria-hidden="true">
      <span>Grupo</span>
      <span>Casos</span>
      <span>Dónde</span>
      <span>Delitos</span>
      <span>Quién lo acusa</span>
      <span>Primera noticia</span>
    </div>
  );
}

/** One group: what an analyst compares, and the way into its page. */
export function GroupRow({
  group,
  now,
  before,
  most,
  within,
  children,
}: {
  group: NewGroup | KnownGroup;
  now: number;
  /** Null for a group that had no name before. */
  before: number | null;
  /** The largest count of the page, for the length of the bars. */
  most: number;
  /** The place the page is about, which no row repeats. */
  within: string;
  children?: ReactNode;
}) {
  const places = useContext(PlacesContext);
  const length = (cases: number) => ({ width: `${(100 * cases) / most}%` });
  return (
    <li className={css.row}>
      <div className={css.name}>
        <Link to={{ page: "grupos", id: group.id }}>{group.name}</Link>
        {children}
        <div className={css.sources}>
          <Sources sources={group.sources} />
        </div>
      </div>
      <div className={css.cases}>
        <p>
          <b>{now}</b> {before === null ? "ahora" : `ahora, ${before} antes`}
        </p>
        <span aria-hidden="true">
          <i style={length(now)} />
          {before !== null && <i style={length(before)} />}
        </span>
      </div>
      <Tally
        label="Dónde"
        counts={group.places.map(([code, n]) => [
          placeName(places, code, within),
          n,
        ])}
      />
      <Tally
        label="Delitos"
        counts={group.crimes.map(([code, n]) => [crimeName(code), n])}
      />
      <div className={css.backing}>
        <span className={css.label}>Quién lo acusa</span>
        <BackingBar counts={group.backing} />
        <p>{backingText(group.backing)}</p>
      </div>
      <p>
        <span className={css.label}>Primera noticia </span>
        {firstSeen(group.first)}
      </p>
    </li>
  );
}

function Tally({
  label,
  counts,
}: {
  label: string;
  counts: [name: string, cases: number][];
}) {
  return (
    <div className={css.tally}>
      <span className={css.label}>{label}</span>
      {counts.length === 0 && <p>No indicado</p>}
      <ul>
        {counts.map(([name, cases]) => (
          <li key={name}>
            {name} <span title={plural(cases, "caso", "casos")}>{cases}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
