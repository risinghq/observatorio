import type { Count } from "../api.ts";
import { formatCount } from "../format.ts";
import { Link } from "../Link.tsx";
import type { Query } from "../router.ts";
import css from "./Tally.module.css";

/** Counts as bars. Each value opens the acts it counts, through `filter`. */
export function Tally({
  counts,
  filter,
  name,
  filters,
}: {
  counts: Count[];
  filter: string;
  name: (value: string) => string;
  filters: Query;
}) {
  const most = Math.max(...counts.map(([, acts]) => acts));
  return (
    <ul className={css.tally}>
      {counts.map(([value, acts]) => (
        <li key={value}>
          <Link
            to={{ page: "explorar", query: { ...filters, [filter]: value } }}
          >
            {name(value)}
          </Link>
          <span>{formatCount(acts)}</span>
          <i style={{ width: `${(100 * acts) / most}%` }} />
        </li>
      ))}
    </ul>
  );
}
