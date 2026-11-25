import { useCallback, useEffect, useState } from "react";

// Every screen a reader can share has a URL, so a link in a report or a chat
// opens the same view, and the browser's back button steps back through it.

export type Place =
  | { page: "vistas"; domain?: string; code?: string }
  | { page: "red"; area?: string; node?: number }
  | { page: "mapa"; modalidad?: string }
  | { page: "revision" }
  | { page: "gestion" }
  | { page: "manual" };

export type Go = (place: Place) => void;

const SIMPLE = new Set(["revision", "gestion", "manual"]);

export function parsePlace(pathname: string, search: string): Place {
  const parts = pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const query = new URLSearchParams(search);
  const [page, a, b] = parts;
  if (page === "vistas" && a && b) return { page, domain: a, code: b };
  if (page === "red") {
    const node = Number(a);
    if (a && Number.isInteger(node) && node > 0) return { page, node };
    const area = query.get("area");
    return area ? { page, area } : { page };
  }
  if (page === "mapa") {
    const modalidad = query.get("modalidad");
    return modalidad ? { page, modalidad } : { page };
  }
  if (page && SIMPLE.has(page)) return { page } as Place;
  return { page: "vistas" };
}

export function placeUrl(place: Place): string {
  const seg = encodeURIComponent;
  switch (place.page) {
    case "vistas":
      return place.domain && place.code
        ? `/vistas/${seg(place.domain)}/${seg(place.code)}`
        : "/";
    case "red":
      if (place.node) return `/red/${place.node}`;
      return place.area ? `/red?area=${seg(place.area)}` : "/red";
    case "mapa":
      return place.modalidad
        ? `/mapa?modalidad=${seg(place.modalidad)}`
        : "/mapa";
    default:
      return `/${place.page}`;
  }
}

function current(): Place {
  return parsePlace(window.location.pathname, window.location.search);
}

/** The place in the address bar, and `go` to push a new one. */
export function usePlace(): [Place, Go] {
  const [place, setPlace] = useState(current);

  useEffect(() => {
    const back = () => setPlace(current());
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  const go = useCallback<Go>((next) => {
    const url = placeUrl(next);
    if (url !== window.location.pathname + window.location.search) {
      history.pushState(null, "", url);
    }
    window.scrollTo(0, 0);
    setPlace(next);
  }, []);

  return [place, go];
}
