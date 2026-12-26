import { crimeName, formatCount } from "../format.ts";
import { Link } from "../Link.tsx";
import { monthName } from "../map/data.ts";
import { REPORTED, useOfficial, type Official } from "../map/official.ts";
import { Source } from "../parts/Heading.tsx";
import { RECENT } from "../rising/rises.ts";
import type { Query } from "../router.ts";
import css from "./HowMuch.module.css";

const MAIN = ["extorsion", "robo", "secuestro"];
/** With fewer reports before, a percentage swings on a handful. */
const TREND_REPORTS = 50;

/** The police count crimes by place and type alone. */
function countedCrimes({ crime, place: _place, ...rest }: Query): string[] {
  const { days: _d, from: _f, to: _t, todo: _all, ...others } = rest;
  if (Object.values(others).some(Boolean)) return [];
  if (!crime) return MAIN;
  return REPORTED[crime] ? [crime] : [];
}

/**
 * How much crime there is, as the police count it. The press tells who and how,
 * and what it leaves out would make its own count mislead.
 */
export function HowMuch({ query }: { query: Query }) {
  const { place = "" } = query;
  const figures = useOfficial(countedCrimes(query), place);
  const [one] = figures;
  if (!one) return null;
  return (
    <section className={css.much}>
      <header className={css.head}>
        <h2>Cuánto se denuncia</h2>
        <Source of="policia" />
      </header>
      <ul>
        {figures.map((f) => (
          <li key={f.crime}>
            <Link
              to={{
                page: "mapa",
                query: { modalidad: REPORTED[f.crime]!, lugar: place },
              }}
            >
              {crimeName(f.crime)}
            </Link>
            <b>{formatCount(f.reports)}</b>
            <span className="muted">{trend(f)}</span>
          </li>
        ))}
      </ul>
      <p className="muted">
        De {monthName(one.first)} a {monthName(one.last)}, frente a los {RECENT}{" "}
        meses anteriores.
      </p>
    </section>
  );
}

function trend({ reports, before }: Official): string {
  if (before < TREND_REPORTS) return `antes ${formatCount(before)}`;
  const change = Math.round((reports / before - 1) * 100);
  if (!change) return "igual";
  return `${Math.abs(change)}% ${change > 0 ? "más" : "menos"}`;
}
