import { useContext, type ReactNode } from "react";

import type { GroupInfo, Summary } from "../api.ts";
import {
  armsName,
  backingName,
  crimeName,
  plural,
  stateName,
  targetName,
} from "../format.ts";
import { placeName, PlacesContext } from "../places.ts";
import type { Query } from "../router.ts";
import css from "./Heading.module.css";
import { Period } from "./Period.tsx";

/** What the screen shows, in words. Each part of the title can be removed. */
export function Heading({
  query,
  info,
  summary,
  change,
  onEdit,
  children,
}: {
  query: Query;
  info: GroupInfo | null;
  summary: Summary | null;
  change: (values: Query) => void;
  /** Absent when no group is chosen or the reader may not correct it. */
  onEdit?: () => void;
  /** More controls, after the period. */
  children?: ReactNode;
}) {
  const places = useContext(PlacesContext);
  const { group, crime, state, arms, target, place, q, moved } = query;
  // These two speak of the chosen group.
  const { backing, with: other } = Number(group) ? query : {};
  const parts = [
    group && {
      filter: "group",
      text: group === "any" ? "Con algún grupo" : (info?.group.name ?? "Grupo"),
    },
    backing && {
      filter: "backing",
      text: `Según ${backingName(backing).toLowerCase()}`,
    },
    other && { filter: "with", text: withText(other, summary) },
    crime && { filter: "crime", text: crimeName(crime) },
    state && { filter: "state", text: stateName(state) },
    arms && { filter: "arms", text: armsName(arms) },
    target && { filter: "target", text: `Contra ${targetName(target)}` },
    place && { filter: "place", text: placeName(places, place) },
    q && { filter: "q", text: `«${q}»` },
    moved && { filter: "moved", text: "Casos anteriores con novedades" },
  ].filter((p) => !!p);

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
          <h1>Crimen organizado en el Perú</h1>
        )}
        {summary && (
          <p className={css.count} aria-live="polite">
            {countText(summary, info?.group.id)}
          </p>
        )}
        {summary && summary.moved > 0 && !moved && (
          <p>
            <button
              type="button"
              className="link"
              onClick={() => change({ moved: "1" })}
            >
              {plural(summary.moved, "caso anterior", "casos anteriores")} con
              capturas, incautaciones o condenas en este periodo
            </button>
          </p>
        )}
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

/** "Rival de La Jauría", from a filter such as "rival-12". */
function withText(filter: string, summary: Summary | null): string {
  const [kind, id] = filter.split("-");
  const name =
    summary?.relations.find((r) => r.id === Number(id))?.name ?? "otro grupo";
  if (kind === "rival") return `Rival de ${name}`;
  return kind === "junto" ? `Junto a ${name}` : `Mencionado con ${name}`;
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
