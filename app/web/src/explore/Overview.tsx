import type { Summary } from "../api.ts";
import { crimeName, targetName } from "../format.ts";
import type { Query } from "../router.ts";
import { Changes } from "./Changes.tsx";
import { Facet } from "./Facet.tsx";
import { HowMuch } from "./HowMuch.tsx";
import { Months } from "./Months.tsx";
import css from "./Overview.module.css";

const TOP = 4;

/** The list in figures: when, what kind, and what the police count. */
export function Overview({
  summary,
  query,
  onPeriod,
  onPick,
}: {
  summary: Summary;
  query: Query;
  onPeriod: (values: Query) => void;
  onPick: (values: Query) => void;
}) {
  // With a crime chosen its kind is known, and whom it hits is not.
  const kind = query.crime
    ? {
        title: "Contra quién",
        filter: "target",
        counts: summary.targets,
        name: targetName,
      }
    : {
        title: "Delitos",
        filter: "crime",
        counts: summary.crimes,
        name: crimeName,
      };
  return (
    <div className={css.overview}>
      <div className={css.figures}>
        {summary.months.length > 0 && (
          <Months counts={summary.months} query={query} onPick={onPeriod} />
        )}
        <Facet
          title={kind.title}
          rows={kind.counts
            .filter(([code]) => code !== "otro")
            .map(([value, count]) => ({
              value,
              label: kind.name(value),
              count,
            }))}
          first={TOP}
          chosen={query[kind.filter]}
          onPick={(value) => onPick({ [kind.filter]: value })}
        />
        <HowMuch query={query} />
      </div>
      <Changes summary={summary} query={query} onPick={onPick} />
    </div>
  );
}
