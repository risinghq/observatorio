import { createContext } from "react";

import type { Count } from "./api.ts";
import { fold } from "./format.ts";

/**
 * Names by INEI code: two digits are a department, four a province and six a
 * district.
 */
export type Places = Map<string, string>;

export const PlacesContext = createContext<Places>(new Map());

/**
 * "El Porvenir, Trujillo, La Libertad", from the smallest place up. The larger
 * places that also hold `within` are left out: its reader knows them.
 */
export function placeName(places: Places, ubigeo: string, within = ""): string {
  const names = [6, 4, 2]
    .map((digits) => ubigeo.slice(0, digits))
    .filter((code, i, codes) => code !== codes[i - 1])
    .filter((code) => code === ubigeo || !within.startsWith(code))
    .map((code) => places.get(code))
    .filter((name) => name !== undefined);
  // A capital often shares its province's name, not always with its accents.
  return (
    names
      .filter((n, i) => i === 0 || fold(n) !== fold(names[i - 1]!))
      .join(", ") || ubigeo
  );
}

/** A part of a larger place, told apart when both share a name. */
export function areaName(places: Places, code: string): string {
  const name = places.get(code) ?? code;
  const parent = places.get(code.slice(0, -2));
  if (!parent || fold(parent) !== fold(name)) return name;
  return `${name} (${code.length === 6 ? "distrito" : "provincia"})`;
}

/** The place whose parts are counted. A district is seen beside its neighbours. */
export const placeInView = (place: string): string => place.slice(0, 4);

/** Acts in each part of the place in view, most first. */
export function areaCounts(counts: Count[], place: string): Count[] {
  const inView = placeInView(place);
  const digits = inView.length + 2;
  const sums = new Map<string, number>();
  for (const [code, n] of counts) {
    if (code.length < digits || !code.startsWith(inView)) continue;
    const area = code.slice(0, digits);
    sums.set(area, (sums.get(area) ?? 0) + n);
  }
  return [...sums].sort((a, b) => b[1] - a[1]);
}
