import type { Summary } from "../api.ts";
import { formatCount } from "../format.ts";
import type { Query } from "../router.ts";

/**
 * Says when the lists leave common crimes out, and lets them in. A search that
 * names a crime, a group or words leaves nothing out.
 */
export function Scope({
  query,
  summary,
  change,
}: {
  query: Query;
  summary: Summary;
  change: (values: Query) => void;
}) {
  const { todo, crime, group, q, hechos } = query;
  if (crime || group || q || hechos) return null;
  const common = summary.all - summary.total;
  if (!todo && !common) return null;
  return (
    <p>
      {todo ? "Incluye delitos comunes. " : "Solo crimen organizado. "}
      <button
        type="button"
        className="link"
        onClick={() => change({ todo: todo ? "" : "1" })}
      >
        {todo
          ? "Ver solo crimen organizado"
          : `Incluir ${formatCount(common)} de delitos comunes`}
      </button>
    </p>
  );
}
