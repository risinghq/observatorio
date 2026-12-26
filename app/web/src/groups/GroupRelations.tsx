import { useState } from "react";

import type { GroupInfo, Summary } from "../api.ts";
import { formatCount, plural } from "../format.ts";
import { Link } from "../Link.tsx";
import { Source } from "../parts/Heading.tsx";
import { Part } from "../parts/Part.tsx";
import type { Place } from "../router.ts";
import css from "./GroupRelations.module.css";

const FIRST = 6;

const KINDS = [
  {
    kind: "junto",
    title: "Acusados del mismo caso",
    note: "La prensa acusa a los dos. No prueba que trabajen juntos.",
  },
  {
    kind: "rival",
    title: "Enfrentados",
    note: "La prensa llama rival a uno, o dice que uno atacó al otro.",
  },
  {
    kind: "mencion",
    title: "Nombrados en el mismo caso",
    note: "La prensa no dice qué relación tienen.",
  },
] as const;

/** Whom the group appears with, each kind of tie apart, and who shares its name. */
export function GroupRelations({
  info: { group, members, heads },
  relations,
}: {
  info: GroupInfo;
  relations: Summary["relations"];
}) {
  const ties = KINDS.map(({ kind, title, note }) => ({
    title,
    note,
    others: relations
      .filter((other) => other.kind === kind)
      .map(({ id, name, acts }) => ({
        id,
        name,
        acts,
        cases: {
          page: "casos" as const,
          query: { group: String(group.id), with: `${kind}-${id}` },
        },
      })),
  }));
  const namesakes = [...heads, ...members];
  if (!relations.length && !namesakes.length) return null;

  return (
    <div className={css.relations}>
      <Part title="Con quién aparece" aside={<Source of="prensa" />}>
        <div className={css.kinds}>
          {ties
            .filter(({ others }) => others.length)
            .map((tie) => (
              <Others key={tie.title} {...tie} />
            ))}
          {namesakes.length > 0 && (
            <Others
              title="Con nombre parecido"
              note="Un nombre lleva dentro al otro. No prueba que sean la misma organización."
              others={namesakes}
            />
          )}
        </div>
      </Part>
    </div>
  );
}

type Other = {
  id: number;
  name: string;
  acts: number;
  /** The cases that hold both. Namesakes may share none. */
  cases?: Place;
};

function Others({
  title,
  note,
  others,
}: {
  title: string;
  note: string;
  others: Other[];
}) {
  const [all, setAll] = useState(false);
  return (
    <section>
      <h3>{title}</h3>
      <p className={css.note}>{note}</p>
      <ul className={css.others}>
        {(all ? others : others.slice(0, FIRST)).map(
          ({ id, name, acts, cases }) => (
            <li key={id}>
              <Link to={{ page: "grupos", id }}>{name}</Link>
              {cases ? (
                <Link
                  to={cases}
                  aria-label={`${plural(acts, "caso", "casos")} con ${name}`}
                >
                  {plural(acts, "caso", "casos")}
                </Link>
              ) : (
                <span>{plural(acts, "caso", "casos")}</span>
              )}
            </li>
          ),
        )}
      </ul>
      {others.length > FIRST && (
        <button
          type="button"
          className={`link ${css.more}`}
          aria-expanded={all}
          aria-label={`${all ? "Ver menos" : "Ver todos"}: ${title}`}
          onClick={() => setAll(!all)}
        >
          {all ? "Ver menos" : `Ver los ${formatCount(others.length)}`}
        </button>
      )}
    </section>
  );
}
