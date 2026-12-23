import { useState } from "react";

import { Field } from "../Field.tsx";
import { formatDay } from "../format.ts";
import { monthName } from "../map/data.ts";
import { Menu } from "../Menu.tsx";
import {
  dayAgo,
  FIRST_MONTH,
  monthRange,
  setRange,
  type Range,
} from "../period.ts";
import type { Query } from "../router.ts";
import { Segmented } from "../Segmented.tsx";
import css from "./Period.module.css";

const RECENT = [
  { value: "7", label: "7 días" },
  { value: "30", label: "30 días" },
  { value: "365", label: "12 meses" },
  { value: "", label: "Todo" },
];

/** When: the last days, everything, or two dates. */
export function Period({
  query: { days = "", from = "", to = "" },
  change,
}: {
  query: Query;
  change: (values: Query) => void;
}) {
  const dated = !days && (from || to);
  return (
    <>
      <Segmented
        label="Periodo"
        options={RECENT}
        value={dated ? null : days}
        onPick={(value) => change({ ...setRange(), days: value })}
      />
      <Menu
        label={dated ? rangeName({ from, to }) : "Fechas"}
        pressed={Boolean(dated)}
      >
        {(close) => (
          <Dates
            from={from}
            to={to}
            onPick={(range) => {
              change(setRange(range));
              close();
            }}
          />
        )}
      </Menu>
    </>
  );
}

function Dates({
  from,
  to,
  onPick,
}: Range & { onPick: (range: Range) => void }) {
  const [first, setFirst] = useState(from);
  const [last, setLast] = useState(to);
  return (
    <form
      className={css.dates}
      onSubmit={(e) => {
        e.preventDefault();
        onPick({ from: first, to: last });
      }}
    >
      <Field label="Desde">
        <input
          type="date"
          min={`${FIRST_MONTH}-01`}
          max={last || dayAgo(0)}
          value={first}
          onChange={(e) => setFirst(e.target.value)}
        />
      </Field>
      <Field label="Hasta">
        <input
          type="date"
          min={first || `${FIRST_MONTH}-01`}
          max={dayAgo(0)}
          value={last}
          onChange={(e) => setLast(e.target.value)}
        />
      </Field>
      <button type="submit" className="primary">
        Ver estas fechas
      </button>
    </form>
  );
}

function rangeName({ from, to }: Range): string {
  const month = from.slice(0, 7);
  if (from && to === monthRange(month).to && from.endsWith("-01"))
    return monthName(month);
  if (!to) return `Desde el ${formatDay(from)}`;
  if (!from) return `Hasta el ${formatDay(to)}`;
  return `${formatDay(from)} al ${formatDay(to)}`;
}
