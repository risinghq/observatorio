import type { Group } from "../api.ts";
import { formatDay, plural } from "../format.ts";
import { Link } from "../Link.tsx";
import { Source } from "../parts/Heading.tsx";
import { Part } from "../parts/Part.tsx";
import css from "./PlaceAnswers.module.css";

const FIRST = 6;

/** The groups the press blames for acts in a place, with those acts at hand. */
export function Accused({ groups, place }: { groups: Group[]; place: string }) {
  const blamed = groups
    .filter(({ acts }) => acts > 0)
    .sort((a, b) => b.acts - a.acts)
    .slice(0, FIRST);
  if (!blamed.length) return null;

  return (
    <div className={css.unprinted}>
      <Part title="A qué grupos acusa la prensa" aside={<Source of="prensa" />}>
        <ul className={css.accused}>
          {blamed.map(({ id, name, acts, last }) => (
            <li key={id}>
              <Link to={{ page: "grupos", id }}>{name}</Link>
              <span>
                <Link
                  to={{
                    page: "casos",
                    query: { place, group: String(id), days: "180" },
                  }}
                >
                  {plural(acts, "caso", "casos")}
                </Link>
                , el último el {formatDay(last)}
              </span>
            </li>
          ))}
        </ul>
      </Part>
    </div>
  );
}
