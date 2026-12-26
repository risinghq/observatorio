import type { GroupInfo, Summary } from "../api.ts";
import {
  armsName,
  attackersName,
  backingName,
  crimeName,
  demandName,
  motiveName,
  settingName,
  shiftName,
  stateName,
  targetName,
  tradeName,
  vehicleName,
  wayName,
} from "../format.ts";
import { placeName, type Places } from "../places.ts";
import type { Query } from "../router.ts";

/** The title of a search with no filter that `titleParts` tells. */
export const plainTitle = ({ todo }: Query): string =>
  todo
    ? "Delitos en la prensa del Perú"
    : "Crimen organizado en la prensa del Perú";

/** The filters in words, each with the filter it names. */
export function titleParts(
  query: Query,
  info: GroupInfo | null,
  summary: Summary | null,
  places: Places,
): { filter: string; text: string }[] {
  const { hechos, group, crime, state, arms, target, place, q, moved } = query;
  const { company, trade, shift, setting, way } = query;
  const { motive, vehicle, attackers, demand } = query;
  // These speak of the chosen group.
  const chosen: Query = Number(group) ? query : {};
  const { accused, family, backing, with: other } = chosen;
  return [
    hechos && {
      filter: "hechos",
      text: hechos.includes(",") ? "Casos elegidos" : "Un caso que sigues",
    },
    group && {
      filter: "group",
      text: group === "any" ? "Con algún grupo" : (info?.group.name ?? "Grupo"),
    },
    accused && { filter: "accused", text: "Solo donde lo acusan" },
    family && { filter: "family", text: "Y los que llevan su nombre" },
    backing && {
      filter: "backing",
      text: `Según ${backingName(backing).toLowerCase()}`,
    },
    other && { filter: "with", text: withText(other, summary) },
    crime && { filter: "crime", text: crimeName(crime) },
    state && { filter: "state", text: stateName(state) },
    arms && { filter: "arms", text: armsName(arms) },
    target && { filter: "target", text: `Contra ${targetName(target)}` },
    company && { filter: "company", text: `Empresa: ${company}` },
    trade && { filter: "trade", text: `Víctima: ${tradeName(trade)}` },
    shift && { filter: "shift", text: shiftName(shift) },
    setting && { filter: "setting", text: settingName(setting) },
    way && { filter: "way", text: wayName(way) },
    motive && { filter: "motive", text: `Motivo: ${motiveName(motive)}` },
    vehicle && { filter: "vehicle", text: vehicleName(vehicle) },
    attackers && { filter: "attackers", text: attackersName(attackers) },
    demand && { filter: "demand", text: `${demandName(demand)} exigido` },
    place && { filter: "place", text: placeName(places, place) },
    q && { filter: "q", text: `«${q}»` },
    moved && { filter: "moved", text: "Casos anteriores con novedades" },
  ].filter((p) => !!p);
}

/** "Rival de La Jauría", from a filter such as "rival-12". */
function withText(filter: string, summary: Summary | null): string {
  const [kind, id] = filter.split("-");
  const name =
    summary?.relations.find((r) => r.id === Number(id))?.name ?? "otro grupo";
  if (kind === "rival") return `Rival de ${name}`;
  return kind === "junto" ? `Junto a ${name}` : `Mencionado con ${name}`;
}
