import { createContext, useCallback, useEffect, useState } from "react";

import { rememberedArea } from "./area.ts";

// Every screen, with its filters, has a URL: a link in a report or a chat opens
// the same view, and the browser's back button steps back through it.

const SCREENS = [
  "hoy",
  "seguimiento",
  "explorar",
  "informe",
  "grupos",
  "alzas",
  "donde",
  "victimas",
  "cobertura",
  "mapa",
  "usuarios",
] as const;
/**
 * "hoy" is what is new and "explorar" the lists. "hechos" and "noticias" are
 * one act or story.
 */
export type Page = (typeof SCREENS)[number] | "hechos" | "noticias";

/** What took the place of a page that is gone. */
const RENAMED: Record<string, Page | undefined> = {
  empresas: "seguimiento",
  resumen: "hoy",
};

export type Query = Record<string, string>;
export type Place = { page: Page; id?: number; query?: Query };

export type Go = (place: Place) => void;

/**
 * The place an address names. A saved link to a page that is gone opens the
 * one that took its place, with the same filters.
 */
export function parsePlace(pathname: string, search: string): Place {
  const [name, last] = pathname.split("/").filter(Boolean);
  const id = last && /^[1-9]\d*$/.test(last) ? Number(last) : undefined;
  if (id && (name === "hechos" || name === "noticias"))
    return { page: name, id };

  const query: Query = Object.fromEntries(new URLSearchParams(search));
  if (id && name === "grupos")
    return { page: "explorar", query: { ...query, group: String(id) } };
  if (name === "buscar" && query.q) query.ver = "noticias";

  const filtered = Object.keys(query).length > 0;
  const page =
    RENAMED[name ?? ""] ??
    SCREENS.find((s) => s === name) ??
    (filtered ? "explorar" : "hoy");
  return filtered ? { page, query } : { page };
}

/** The filters with some changed. What speaks of a group goes when it does. */
export const withFilters = (query: Query, values: Query): Query => ({
  ...query,
  ...("group" in values && { with: "", backing: "", family: "" }),
  ...values,
});

/** The query as a string with its leading "?", without the empty values. */
export function queryString(query: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value) params.set(key, value);
  return params.size ? `?${params}` : "";
}

export function placeUrl({ page, id, query = {} }: Place): string {
  if (id) return `/${page}/${id}`;
  return `/${page}${queryString(query)}`;
}

/** The bare address opens each reader's own area. */
function current(): Place {
  const { pathname, search } = window.location;
  if (pathname === "/" && !search)
    return { page: "hoy", query: { place: rememberedArea() } };
  return parsePlace(pathname, search);
}

/** The place in the address bar, and `go` to change it. */
export function usePlace(): [Place, Go] {
  const [place, setPlace] = useState(current);

  useEffect(() => {
    const back = () => setPlace(current());
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  const go = useCallback<Go>((next) => {
    const url = placeUrl(next);
    if (url !== window.location.pathname + window.location.search)
      history.pushState(null, "", url);
    window.scrollTo(0, 0);
    setPlace(current());
  }, []);

  return [place, go];
}

export const GoContext = createContext<Go>(() => {});
