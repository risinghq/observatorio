import { useContext, type RefObject } from "react";

import type { GroupInfo, Summary } from "../api.ts";
import { plural } from "../format.ts";
import { Source } from "../parts/Heading.tsx";
import { PlacesContext } from "../places.ts";
import type { Query } from "../router.ts";
import { Family } from "./Family.tsx";
import { chosenGroup, everyDay, finding, periodText } from "./finding.ts";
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
  onEdit,
}: {
  titleRef: RefObject<HTMLHeadingElement | null>;
  query: Query;
  info: GroupInfo | null;
  /** Null while it counts. */
  summary: Summary | null;
  /** Whether the list is of stories, which say themselves how many they are. */
  stories: boolean;
  change: (values: Query) => void;
  /** Absent when no group is chosen or the reader may not correct it. */
  onEdit?: () => void;
}) {
  const places = useContext(PlacesContext);
  const named = summary && !query.family && chosenGroup(query, summary);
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
      {named && named.mentions > 0 && (
        <p className={css.note}>
          En {named.mentions} más aparece sin ser el autor.
        </p>
      )}
      {info && <Family info={info} query={query} change={change} />}
      {info && (info.spellings.length > 0 || onEdit) && (
        <p className={css.note}>
          {info.spellings.length > 0 &&
            `También escrito: ${info.spellings.map((s) => s.name).join(", ")}. `}
          {onEdit && (
            <button type="button" className="link" onClick={onEdit}>
              Corregir este grupo
            </button>
          )}
        </p>
      )}
    </header>
  );
}
