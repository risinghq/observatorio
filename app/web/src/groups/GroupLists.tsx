import { useState } from "react";

import { formatCount } from "../format.ts";
import css from "./GroupLists.module.css";
import { GroupRow } from "./GroupTable.tsx";
import type { KnownGroup, NewGroup } from "./trend.ts";

/** The new names shown before the reader asks for the rest. */
const FIRST = 10;

type Shared = {
  /** The largest count of the page. */
  most: number;
  /** The place the page is about. */
  within: string;
};

/** The names no story had before this period. */
export function NewNames({
  groups,
  ...shared
}: Shared & { groups: NewGroup[] }) {
  const [all, setAll] = useState(false);
  if (!groups.length) return null;
  return (
    <section>
      <header className={css.title}>
        <h2>
          Nombres nuevos <span>{formatCount(groups.length)}</span>
        </h2>
        <p>
          Ninguna noticia los nombraba antes. Un nombre nuevo puede ser otra
          forma de llamar a un grupo conocido.
        </p>
      </header>
      <ul>
        {(all ? groups : groups.slice(0, FIRST)).map((g) => (
          <GroupRow key={g.id} group={g} now={g.acts} before={null} {...shared}>
            {g.from.length > 0 && (
              <p>Lleva el nombre de {g.from.map((f) => f.name).join(", ")}</p>
            )}
          </GroupRow>
        ))}
      </ul>
      {!all && groups.length > FIRST && (
        <p className={css.cut}>
          Aquí van los {FIRST} con más casos, de {formatCount(groups.length)}.
        </p>
      )}
      {groups.length > FIRST && (
        <button
          type="button"
          className={css.more}
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all
            ? "Ver menos"
            : `Ver los ${formatCount(groups.length)} nombres nuevos`}
        </button>
      )}
    </section>
  );
}

/** The groups named before, those that gain most cases first. */
export function KnownGroups({
  title,
  note,
  groups,
  ...shared
}: Shared & { title: string; note?: string; groups: KnownGroup[] }) {
  if (!groups.length) return null;
  const gain = ({ now, before }: KnownGroup) => now - before;
  const sorted = [...groups].sort((a, b) => gain(b) - gain(a) || b.now - a.now);
  return (
    <section>
      <header className={css.title}>
        <h2>
          {title} <span>{formatCount(groups.length)}</span>
        </h2>
        {note && <p>{note}</p>}
      </header>
      <ul>
        {sorted.map((g) => (
          <GroupRow
            key={g.id}
            group={g}
            now={g.now}
            before={g.before}
            {...shared}
          >
            {g.family && (
              <p>
                Con los que llevan su nombre: {g.family.now} ahora,{" "}
                {g.family.before} antes
              </p>
            )}
          </GroupRow>
        ))}
      </ul>
    </section>
  );
}
