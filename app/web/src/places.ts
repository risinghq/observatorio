import { createContext } from "react";

import { fold } from "./format.ts";

/**
 * Names by INEI code: two digits are a department, four a province and six a
 * district.
 */
export type Places = Map<string, string>;

export const PlacesContext = createContext<Places>(new Map());

/** "El Porvenir, Trujillo, La Libertad", from the smallest place up. */
export function placeName(places: Places, ubigeo: string): string {
  const names = [6, 4, 2]
    .filter((digits) => ubigeo.length >= digits)
    .map((digits) => places.get(ubigeo.slice(0, digits)))
    .filter((name) => name !== undefined);
  // A capital often shares its province's name, not always with its accents.
  return (
    names
      .filter((n, i) => i === 0 || fold(n) !== fold(names[i - 1]!))
      .join(", ") || ubigeo
  );
}

export function placesUnder(places: Places, prefix: string, digits: number) {
  return [...places]
    .filter(([code]) => code.length === digits && code.startsWith(prefix))
    .map(([code, name]) => ({ code, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}
