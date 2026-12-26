import { createContext } from "react";

import type { Count } from "./api.ts";
import { LIMA_AND_CALLAO } from "./area.ts";
import { fold } from "./format.ts";

/**
 * Names by INEI code: two digits are a department, four a province and six a
 * district.
 */
export type Places = Map<string, string>;

export const PlacesContext = createContext<Places>(new Map());

/** The codes of a place. An area may join several, separated by commas. */
const codesOf = (place: string): string[] => place.split(",");

/** Whether a code is the place or a part of it. Every code is in "". */
export const inPlace = (code: string, place: string): boolean =>
  codesOf(place).some((prefix) => code.startsWith(prefix));

/**
 * "El Porvenir, Trujillo, La Libertad", from the smallest place up. The larger
 * places that also hold `within` are left out: its reader knows them.
 */
export function placeName(places: Places, place: string, within = ""): string {
  if (place === LIMA_AND_CALLAO) return "Lima y Callao";
  return codesOf(place)
    .map((code) => nameOf(places, code, codesOf(within)))
    .join(" y ");
}

function nameOf(places: Places, ubigeo: string, within: string[]): string {
  const names = [6, 4, 2]
    .map((digits) => ubigeo.slice(0, digits))
    .filter((code, i, codes) => code !== codes[i - 1])
    .filter(
      (code) => code === ubigeo || !within.some((w) => w.startsWith(code)),
    )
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

export const isDistrict = (place: string): boolean => /^\d{6}$/.test(place);

/** The place whose parts are counted. A district is seen beside its neighbours. */
export const placeInView = (place: string): string =>
  [...new Set(codesOf(place).map((code) => code.slice(0, 4)))].join();

/** Acts in each part of the place in view, most first. */
export function areaCounts(counts: Count[], place: string): Count[] {
  const inView = codesOf(placeInView(place));
  const sums = new Map<string, number>();
  for (const [code, n] of counts) {
    const whole = inView.find((prefix) => code.startsWith(prefix));
    if (whole === undefined || code.length < whole.length + 2) continue;
    const area = code.slice(0, whole.length + 2);
    sums.set(area, (sums.get(area) ?? 0) + n);
  }
  return [...sums].sort((a, b) => b[1] - a[1]);
}
