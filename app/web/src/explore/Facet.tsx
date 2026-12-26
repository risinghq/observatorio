import { useState } from "react";

import { formatCount } from "../format.ts";
import css from "./Facet.module.css";

type Row = {
  value: string;
  label: string;
  note?: string | false;
  count: number;
};

/** The values acts hold, each a filter. Pressing the one in force lets it go. */
export function Facet({
  title,
  rows,
  first = 8,
  chosen,
  onPick,
}: {
  title: string;
  rows: Row[];
  /** How many are shown before asking for the rest. */
  first?: number;
  chosen?: string;
  onPick: (value: string) => void;
}) {
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const max = Math.max(...rows.map((r) => r.count));
  return (
    <section>
      <h2 className={css.title}>{title}</h2>
      <ul>
        {(all ? rows : rows.slice(0, first)).map((r) => (
          <li key={r.value}>
            <button
              type="button"
              className={css.row}
              aria-pressed={r.value === chosen}
              onClick={() => onPick(r.value === chosen ? "" : r.value)}
            >
              <span>{r.label}</span>
              <span className={css.count}>{formatCount(r.count)}</span>
              {r.note && <span className={css.note}>{r.note}</span>}
              <i style={{ width: `${(r.count / max) * 100}%` }} />
            </button>
          </li>
        ))}
      </ul>
      {rows.length > first && (
        <button type="button" className="link" onClick={() => setAll(!all)}>
          {all ? "Ver menos" : `Ver ${rows.length - first} más`}
        </button>
      )}
    </section>
  );
}
