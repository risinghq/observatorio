import { Field } from "./Field.tsx";
import { useContext } from "react";

import { CRIME_NAMES, TARGET_NAMES } from "../../src/news/labels.ts";
import { formatDay } from "./format.ts";
import { monthName } from "./map/data.ts";
import { PlacesContext, placesUnder } from "./places.ts";
import type { Query } from "./router.ts";

/** Changes some values of the query; an empty value removes the filter. */
export type Change = (values: Query) => void;
type Props = { query: Query; change: Change };

/** The corpus starts here (docs/news.md). */
export const FIRST_MONTH = "2025-01";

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

export function monthRange(month: string): { from: string; to: string } {
  const [year, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${last}` };
}

const daysAgo = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

export function PeriodSelect({ query, change }: Props) {
  const today = daysAgo(0);
  const years = [];
  for (let y = Number(today.slice(0, 4)); y >= 2025; y--) years.push(y);
  const key = (from = "", to = "") => `${from}/${to}`;
  const recent = [
    { label: "Últimos 7 días", value: key(daysAgo(7)) },
    { label: "Últimos 30 días", value: key(daysAgo(30)) },
    { label: "Últimos 90 días", value: key(daysAgo(90)) },
    ...years.map((y) => ({
      label: `Año ${y}`,
      value: key(`${y}-01-01`, `${y}-12-31`),
    })),
  ];
  const months = monthsBetween(FIRST_MONTH, today.slice(0, 7))
    .reverse()
    .map((m) => {
      const { from, to } = monthRange(m);
      return { label: monthName(m), value: key(from, to) };
    });
  const value = key(query.from, query.to);
  const known =
    value === "/" || [...recent, ...months].some((o) => o.value === value);
  return (
    <Field label="Periodo">
      <select
        value={value}
        onChange={(e) => {
          const [from = "", to = ""] = e.target.value.split("/");
          change({ from, to });
        }}
      >
        <option value="/">Todo el periodo</option>
        {!known && (
          <option value={value}>
            {[
              query.from && `Desde ${formatDay(query.from)}`,
              query.to && `hasta ${formatDay(query.to)}`,
            ]
              .filter(Boolean)
              .join(" ")}
          </option>
        )}
        {recent.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
        <optgroup label="Por mes">
          {months.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </optgroup>
      </select>
    </Field>
  );
}

export function CrimeSelect({ query, change }: Props) {
  return (
    <Field label="Delito">
      <select
        value={query.crime ?? ""}
        onChange={(e) => change({ crime: e.target.value })}
      >
        <option value="">Todos los delitos</option>
        {Object.entries(CRIME_NAMES).map(([code, name]) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function TargetSelect({ query, change }: Props) {
  return (
    <Field label="Víctima">
      <select
        value={query.target ?? ""}
        onChange={(e) => change({ target: e.target.value })}
      >
        <option value="">Todas las víctimas</option>
        {Object.entries(TARGET_NAMES).map(([code, name]) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** A department and, once one is chosen, a province or district inside it. */
export function PlaceSelect({ query, change }: Props) {
  const places = useContext(PlacesContext);
  const place = query.place ?? "";
  const department = place.slice(0, 2);
  return (
    <>
      <Field label="Departamento">
        <select
          value={department}
          onChange={(e) => change({ place: e.target.value })}
        >
          <option value="">Todo el Perú</option>
          {placesUnder(places, "", 2).map((d) => (
            <option key={d.code} value={d.code}>
              {d.name}
            </option>
          ))}
        </select>
      </Field>
      {department && (
        <Field label="Provincia o distrito">
          <select
            value={place}
            onChange={(e) => change({ place: e.target.value })}
          >
            <option value={department}>Todas las provincias</option>
            {placesUnder(places, department, 4).map((p) => (
              <optgroup key={p.code} label={p.name}>
                <option value={p.code}>Provincia de {p.name}</option>
                {placesUnder(places, p.code, 6).map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </Field>
      )}
    </>
  );
}
