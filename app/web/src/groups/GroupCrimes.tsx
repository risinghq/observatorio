import type { Count, Summary } from "../api.ts";
import { armsName, crimeName, stateName, targetName } from "../format.ts";
import { Link } from "../Link.tsx";
import { Source } from "../parts/Heading.tsx";
import { Part } from "../parts/Part.tsx";
import { Bars } from "./Bars.tsx";
import css from "./GroupCrimes.module.css";
import { casesOf } from "./links.ts";

/** The values each list shows. */
const FIRST = 6;

/** What the press accuses the group of, against whom and with what arms. */
export function GroupCrimes({
  group,
  summary: { total, crimes, targets, arms, states },
}: {
  group: number;
  summary: Summary;
}) {
  const lists = [
    { title: "Delitos", filter: "crime", counts: crimes, name: crimeName },
    {
      title: "Contra quién",
      filter: "target",
      counts: targets,
      name: targetName,
    },
    { title: "Con qué armas", filter: "arms", counts: arms, name: armsName },
    {
      title: "Cómo va el caso",
      filter: "state",
      counts: states,
      name: stateName,
    },
  ];
  return (
    <Part title="Qué hace, según la prensa" aside={<Source of="prensa" />}>
      <div className={css.lists}>
        {lists.map(({ title, filter, counts, name }) => (
          <Bars
            key={filter}
            rows={counts.slice(0, FIRST).map(([value, cases]) => ({
              key: value,
              name: name(value),
              cases,
              to: casesOf(group, { [filter]: value }),
            }))}
          >
            <h3>{title}</h3>
            <p className="muted">{knownText(counts, total)}</p>
          </Bars>
        ))}
      </div>
      <p className={css.more}>
        <Link to={{ page: "victimas", query: { group: String(group) } }}>
          A qué hora y cómo ataca
        </Link>
      </p>
    </Part>
  );
}

/** In how many cases the press says it, so no bar passes for the whole. */
function knownText(counts: Count[], total: number): string {
  const known = counts.reduce((sum, [, n]) => sum + n, 0);
  if (!known) return "La prensa no lo dice";
  return known === total
    ? "En todos los casos"
    : `La prensa lo dice en ${known} de ${total}`;
}
