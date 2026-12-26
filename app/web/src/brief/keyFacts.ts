import type { Count, Summary } from "../api.ts";
import { comparable } from "../explore/changes.ts";
import { formatCount, plural } from "../format.ts";
import { areaCounts, areaName, isDistrict, type Places } from "../places.ts";
import type { Query } from "../router.ts";

const NAMED = 3;
const LIST = new Intl.ListFormat("es", { type: "conjunction" });

const listed = (counts: Count[]) =>
  LIST.format(
    counts.slice(0, NAMED).map(([name, n]) => `${name} (${formatCount(n)})`),
  );
const countOf = (counts: Count[], code: string) =>
  formatCount(counts.find(([value]) => value === code)?.[1] ?? 0);

/** How many acts, how far the cases got, where they are and who is blamed. */
export function keyFacts(
  summary: Summary,
  query: Query,
  places: Places,
): string {
  const { total, before, states } = summary;
  const place = query.place ?? "";
  if (!total)
    return "La prensa leída no cuenta ningún hecho con estos filtros.";

  const said = [
    `La prensa cuenta ${plural(total, "hecho", "hechos")}` +
      (before && comparable(before)
        ? `; en los días anteriores, ${formatCount(before.total)}.`
        : "."),
  ];
  if (!query.state)
    said.push(
      `Hay capturas en ${countOf(states, "captura")} y condenas en ${countOf(states, "condena")}.`,
    );
  const areas = areaCounts(summary.places, place);
  if (!isDistrict(place) && areas.length) {
    const named = areas.map(([c, n]): Count => [areaName(places, c), n]);
    said.push(`Lugares con más hechos: ${listed(named)}.`);
  }
  said.push(...(Number(query.group) ? aboutGroup(summary) : blamed(summary)));
  return said.join(" ");
}

function blamed({ groups }: Summary): string[] {
  const counts = groups
    .filter((g) => g.acts)
    .sort((a, b) => b.acts - a.acts)
    .map((g): Count => [g.name, g.acts]);
  return counts.length
    ? [`Grupos más señalados como autores: ${listed(counts)}.`]
    : [];
}

function aboutGroup({ backing, relations }: Summary): string[] {
  const said: string[] = [];
  const acts = backing.reduce((sum, [, n]) => sum + n, 0);
  if (acts)
    said.push(
      `Al grupo le atribuye ${plural(acts, "hecho", "hechos")}: ${countOf(backing, "oficial")} según una entidad del Estado, ${countOf(backing, "varios")} según dos o más medios y ${countOf(backing, "uno")} según un solo medio.`,
    );
  const rivals = relations
    .filter((r) => r.kind === "rival")
    .map((r): Count => [r.name, r.acts]);
  if (rivals.length) said.push(`Rivales según la prensa: ${listed(rivals)}.`);
  return said;
}
