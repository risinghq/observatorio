import { describe, expect, test } from "vitest";

import { parsePlace, placeUrl, type Place } from "../src/router.ts";

describe("router", () => {
  test("every place survives a trip through its URL", () => {
    const places: Place[] = [
      { page: "inicio" },
      { page: "inicio", query: { place: "1301", from: "2026-01-01" } },
      { page: "inicio", query: { q: "La Nueva Jauría", ver: "noticias" } },
      { page: "hechos", id: 7 },
      { page: "noticias", id: 9 },
      { page: "mapa", query: { modalidad: "Extorsión" } },
      { page: "usuarios" },
    ];
    for (const place of places) {
      const url = new URL(placeUrl(place), "https://o.example");
      expect(parsePlace(url.pathname, url.search)).toEqual(place);
    }
  });

  test("a link saved from an older page opens the same filters", () => {
    expect(parsePlace("/grupos/42", "")).toEqual({
      page: "inicio",
      query: { group: "42" },
    });
    expect(parsePlace("/hechos", "?crime=extorsion")).toEqual({
      page: "inicio",
      query: { crime: "extorsion" },
    });
    expect(parsePlace("/buscar", "?q=cupos")).toEqual({
      page: "inicio",
      query: { q: "cupos", ver: "noticias" },
    });
  });

  test("a path the app does not know opens the main screen", () => {
    for (const path of ["/red", "/hechos/abc", "/hechos/0", "/noticias"])
      expect(parsePlace(path, "")).toEqual({ page: "inicio" });
  });
});
