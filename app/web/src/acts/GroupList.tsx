import type { GroupRef } from "../api.ts";
import { roleName } from "../format.ts";
import { Link } from "../Link.tsx";
import css from "./GroupList.module.css";

/** The groups an act names and what the press says of each. */
export function GroupList({ groups }: { groups: GroupRef[] }) {
  if (!groups.length) return null;
  return (
    <ul className={css.groups}>
      {groups.map((g) => (
        <li key={g.id}>
          <Link to={{ page: "inicio", query: { group: String(g.id) } }}>
            {g.name}
          </Link>{" "}
          <span className="muted">{roleName(g.role)}</span>
        </li>
      ))}
    </ul>
  );
}
