import { useContext } from "react";

import type { AttackedCompanies } from "../api.ts";
import { formatDay, plural } from "../format.ts";
import { Link } from "../Link.tsx";
import { placeName, PlacesContext } from "../places.ts";
import css from "./CompanyRow.module.css";

/** A company's last attack, its past ones and who the press accuses. */
export function CompanyRow({
  company,
  since,
}: {
  company: AttackedCompanies["companies"][number];
  since: string;
}) {
  const places = useContext(PlacesContext);
  const { name, recent, total, last, place, groups } = company;
  const cases = { company: name, from: since };
  return (
    <li>
      <Link to={{ page: "explorar", query: cases }}>{name}</Link>
      <p>
        {recent > 1 ? `${recent} hechos en el periodo. El último` : "Un hecho"},
        el {formatDay(last)}
        {place && ` en ${placeName(places, place)}`}.
      </p>
      <p className={css.past}>
        {total > recent &&
          `${plural(total, "hecho", "hechos")} desde el ${formatDay(since)}. `}
        {groups.length > 0 && "La prensa señala a "}
        {groups.map((group, at) => (
          <span key={group.id}>
            {at > 0 && ", "}
            <Link
              to={{
                page: "explorar",
                query: { ...cases, group: String(group.id) },
              }}
            >
              {group.name}
            </Link>
          </span>
        ))}
        {groups.length > 0 && "."}
      </p>
    </li>
  );
}
