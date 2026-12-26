import { useContext } from "react";

import type { RelationKind } from "../../../src/news/relations.ts";
import type { Count, Group, Summary } from "../api.ts";
import {
  armsName,
  backingName,
  crimeName,
  stateName,
  targetName,
} from "../format.ts";
import { placeName, PlacesContext, type Places } from "../places.ts";
import type { Query } from "../router.ts";
import { Facet } from "./Facet.tsx";

/**
 * What the acts hold, each value a filter. A chosen group shows whom it appears
 * with, and who says it did its acts, in place of the list of groups.
 */
export function Facets({
  summary,
  query,
  onPick,
}: {
  summary: Summary;
  query: Query;
  onPick: (values: Query) => void;
}) {
  const places = useContext(PlacesContext);
  const counted = (
    title: string,
    filter: string,
    counts: Count[],
    name: (code: string) => string,
  ) => (
    <Facet
      title={title}
      rows={counts.map(([value, count]) => ({
        value,
        label: name(value),
        count,
      }))}
      chosen={query[filter]}
      onPick={(value) => onPick({ [filter]: value })}
    />
  );
  const related = (title: string, kind: RelationKind) => (
    <Facet
      title={title}
      rows={summary.relations
        .filter((r) => r.kind === kind)
        .map((r) => ({
          value: `${kind}-${r.id}`,
          label: r.name,
          count: r.acts,
        }))}
      chosen={query.with}
      onPick={(value) => onPick({ with: value })}
    />
  );
  return (
    <>
      {Number(query.group) ? (
        <>
          {counted(
            "Quién le atribuye los casos",
            "backing",
            summary.backing,
            backingName,
          )}
          {related("Señalados por los mismos casos", "junto")}
          {related("Rivales", "rival")}
        </>
      ) : (
        <Facet
          title="Grupos"
          rows={summary.groups.map((g) => ({
            value: String(g.id),
            label: g.name,
            note: groupNote(g, places),
            count: g.acts + g.mentions,
          }))}
          onPick={(group) => onPick({ group })}
        />
      )}
      {counted("Delitos", "crime", otherLast(summary.crimes), crimeName)}
      {counted("Estado del caso", "state", summary.states, stateName)}
      {counted("Armas", "arms", summary.arms, armsName)}
      {counted("Contra quién", "target", summary.targets, targetName)}
      {related("Mencionados en los mismos casos", "mencion")}
    </>
  );
}

/** "Otro delito" says the least, however many acts it holds. */
const otherLast = (crimes: Count[]): Count[] => [
  ...crimes.filter(([crime]) => crime !== "otro"),
  ...crimes.filter(([crime]) => crime === "otro"),
];

/** "Extorsión en Trujillo": what the group mostly does, and where. */
const groupNote = ({ crime, place }: Group, places: Places): string =>
  crimeName(crime) + (place ? ` en ${placeName(places, place, place)}` : "");
