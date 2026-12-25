import { useContext, type ReactNode } from "react";

import type { GroupInfo, Summary } from "../api.ts";
import { plural } from "../format.ts";
import { PlacesContext } from "../places.ts";
import type { Query } from "../router.ts";
import { Family } from "./Family.tsx";
import css from "./Heading.module.css";
import { Period } from "./Period.tsx";
import { Scope } from "./Scope.tsx";
import { plainTitle, titleParts } from "./title.ts";

/** What the screen shows, in words. Each part of the title can be removed. */
export function Heading({
  query,
  info,
  summary,
  counting,
  change,
  onEdit,
  children,
}: {
  query: Query;
  info: GroupInfo | null;
  summary: Summary | null;
  /** Whether `summary` is still that of other filters. */
  counting: boolean;
  change: (values: Query) => void;
  /** Absent when no group is chosen or the reader may not correct it. */
  onEdit?: () => void;
  /** More controls, after the period. */
  children?: ReactNode;
}) {
  const places = useContext(PlacesContext);
  const parts = titleParts(query, info, summary, places);

  return (
    <header className={css.heading}>
      <div className={css.what}>
        {parts.length ? (
          <h1
            className={css.parts}
            aria-label={parts.map((p) => p.text).join(", ")}
          >
            {parts.map(({ filter: name, text }) => (
              <span key={name} className={css.part}>
                {text}
                <button
                  type="button"
                  aria-label={`Quitar ${text}`}
                  onClick={() => change({ [name]: "" })}
                >
                  ×
                </button>
              </span>
            ))}
          </h1>
        ) : (
          <h1>{plainTitle(query)}</h1>
        )}
        {(summary || counting) && (
          <p className={css.count} aria-live="polite">
            {counting || !summary
              ? "Contando…"
              : countText(summary, query.family ? undefined : info?.group.id)}
          </p>
        )}
        {!counting && summary && (
          <Scope query={query} summary={summary} change={change} />
        )}
        {!counting && summary && summary.moved > 0 && !query.moved && (
          <p>
            <button
              type="button"
              className="link"
              onClick={() => change({ moved: "1" })}
            >
              {plural(summary.moved, "caso anterior", "casos anteriores")} con
              novedades en este periodo
            </button>
          </p>
        )}
        {info && <Family info={info} query={query} change={change} />}
        {info && (info.spellings.length > 0 || onEdit) && (
          <p className={css.spellings}>
            {info.spellings.length > 0 &&
              `También escrito: ${info.spellings.map((s) => s.name).join(", ")}. `}
            {onEdit && (
              <button type="button" className="link" onClick={onEdit}>
                Corregir este grupo
              </button>
            )}
          </p>
        )}
      </div>
      <div className={css.controls}>
        <Period query={query} change={change} />
        {children}
      </div>
    </header>
  );
}

function countText({ total, groups }: Summary, group?: number): string {
  const own = groups.find((g) => g.id === group);
  if (!own) return plural(total, "hecho", "hechos");
  const { acts, mentions } = own;
  if (!acts)
    return `La prensa no le atribuye hechos. Aparece en ${mentions} sin ser el autor.`;
  const did = `La prensa le atribuye ${plural(acts, "hecho", "hechos")}.`;
  return mentions ? `${did} En ${mentions} más aparece sin ser el autor.` : did;
}
