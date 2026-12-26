import { useContext, type RefObject } from "react";

import type { GroupInfo, Summary } from "../api.ts";
import { formatCount, plural } from "../format.ts";
import { Link } from "../Link.tsx";
import { Source } from "../parts/Heading.tsx";
import { PlacesContext } from "../places.ts";
import type { Query } from "../router.ts";
import { accusedOnly, everyDay, finding, periodText } from "./finding.ts";
import css from "./Heading.module.css";
import { Scope } from "./Scope.tsx";

/** How many cases there are, of what, and what the count leaves out. */
export function Heading({
  titleRef,
  query,
  info,
  summary,
  stories,
  change,
}: {
  titleRef: RefObject<HTMLHeadingElement | null>;
  query: Query;
  info: GroupInfo | null;
  /** Null while it counts. */
  summary: Summary | null;
  /** Whether the list is of stories, which say themselves how many they are. */
  stories: boolean;
  change: (values: Query) => void;
}) {
  const places = useContext(PlacesContext);
  const accused =
    summary?.groups.find((g) => g.id === info?.group.id)?.acts ?? 0;
  return (
    <header className={css.heading}>
      <h1 ref={titleRef} tabIndex={-1} aria-live="polite">
        {stories
          ? `Noticias con «${query.q}»`
          : finding(query, info, summary, places)}
      </h1>
      <div className={css.about}>
        <Source of="prensa" />
        <p>{periodText(query) || everyDay}</p>
        {summary && <Scope query={query} summary={summary} change={change} />}
        {summary && summary.moved > 0 && !query.moved && (
          <button
            type="button"
            className="link"
            onClick={() => change({ moved: "1" })}
          >
            {plural(summary.moved, "caso anterior", "casos anteriores")} con
            novedades en este periodo
          </button>
        )}
      </div>
      {info && (
        <div className={css.about}>
          {summary && !accusedOnly(query) && !query.family && (
            <Accusation
              acts={accused}
              total={summary.total}
              onPick={() => change({ accused: "1" })}
            />
          )}
          <Link to={{ page: "grupos", id: info.group.id }}>
            Ver la página de {info.group.name}
          </Link>
        </div>
      )}
    </header>
  );
}

/** In how many cases of the list the press accuses the group. */
function Accusation({
  acts,
  total,
  onPick,
}: {
  acts: number;
  total: number;
  onPick: () => void;
}) {
  if (!total) return null;
  if (!acts) return <p>La prensa no lo acusa en ninguno.</p>;
  if (acts === total) return <p>La prensa lo acusa en todos.</p>;
  return (
    <p>
      La prensa lo acusa en {formatCount(acts)}.{" "}
      <button type="button" className="link" onClick={onPick}>
        Ver solo donde lo acusan
      </button>
    </p>
  );
}
