import type { Place } from "./router.ts";

// The area a reader answers for. It is chosen once and every section opens on
// it; the address bar still says which place is on screen.

export const LIMA_AND_CALLAO = "1501,0701";

const KEY = "area";

/** The area last chosen, "" for the whole country. */
export function rememberedArea(): string {
  try {
    return localStorage.getItem(KEY) ?? LIMA_AND_CALLAO;
  } catch {
    // A browser that blocks storage starts on the same area every time.
    return LIMA_AND_CALLAO;
  }
}

export function rememberArea(place: string): void {
  try {
    localStorage.setItem(KEY, place);
  } catch {
    // The choice still holds through the links of this visit.
  }
}

/** The pages that show one area, named by `place` in their address. */
const BY_AREA = new Set<Place["page"]>([
  "hoy",
  "seguimiento",
  "explorar",
  "grupos",
  "alzas",
  "donde",
  "victimas",
  "cobertura",
]);

/** The area on screen, or null on a page that does not show one. */
export const areaOf = ({ page, query }: Place): string | null =>
  BY_AREA.has(page) ? (query?.place ?? "") : null;
