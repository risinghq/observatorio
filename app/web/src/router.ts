import { createContext, useCallback, useEffect, useState } from "react";

// Every screen, with its filters, has a URL: a link in a report or a chat opens
// the same view, and the browser's back button steps back through it.

export const PAGES = [
  "grupos",
  "hechos",
  "buscar",
  "noticias",
  "mapa",
  "usuarios",
] as const;
export type Page = (typeof PAGES)[number];

export type Query = Record<string, string>;
export type Place = { page: Page; id?: number; query?: Query };

export type Go = (place: Place, how?: "push" | "replace") => void;

const WITH_ID = new Set<Page>(["grupos", "hechos", "noticias"]);

export function parsePlace(pathname: string, search: string): Place {
  const [name, id] = pathname.split("/").filter(Boolean);
  const page = PAGES.find((p) => p === name) ?? "grupos";
  if (WITH_ID.has(page) && id && /^[1-9]\d*$/.test(id))
    return { page, id: Number(id) };
  const query = Object.fromEntries(new URLSearchParams(search));
  const place: Place = { page: page === "noticias" ? "buscar" : page };
  if (Object.keys(query).length) place.query = query;
  return place;
}

/** The query as a string with its leading "?", without the empty values. */
export function queryString(query: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value) params.set(key, value);
  return params.size ? `?${params}` : "";
}

export function placeUrl({ page, id, query = {} }: Place): string {
  if (id) return `/${page}/${id}`;
  return (page === "grupos" ? "/" : `/${page}`) + queryString(query);
}

function current(): Place {
  return parsePlace(window.location.pathname, window.location.search);
}

/** The place in the address bar, and `go` to change it. */
export function usePlace(): [Place, Go] {
  const [place, setPlace] = useState(current);

  useEffect(() => {
    const back = () => setPlace(current());
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  const go = useCallback<Go>((next, how = "push") => {
    const url = placeUrl(next);
    if (how === "replace") {
      history.replaceState(null, "", url);
    } else {
      if (url !== window.location.pathname + window.location.search)
        history.pushState(null, "", url);
      window.scrollTo(0, 0);
    }
    setPlace(next);
  }, []);

  return [place, go];
}

export const GoContext = createContext<Go>(() => {});
