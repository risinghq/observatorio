import { describe, expect, test } from "vitest";

import { parsePlace, placeUrl, type Place } from "../src/router.ts";

describe("router", () => {
  test("every place survives a trip through its URL", () => {
    const places: Place[] = [
      { page: "hoy" },
      { page: "seguimiento", query: { place: "1501,0701" } },
      { page: "lugares", query: { place: "150132" } },
      { page: "casos" },
      { page: "casos", query: { place: "1301", from: "2026-01-01" } },
      { page: "casos", query: { q: "La Nueva Jauría", ver: "noticias" } },
      { page: "grupos", query: { days: "30" } },
      { page: "grupos", id: 42 },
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
    expect(parsePlace("/", "?place=1301")).toEqual({
      page: "casos",
      query: { place: "1301" },
    });
    expect(parsePlace("/explorar", "?group=42")).toEqual({
      page: "casos",
      query: { group: "42" },
    });
    expect(parsePlace("/hechos", "?crime=extorsion")).toEqual({
      page: "casos",
      query: { crime: "extorsion" },
    });
    expect(parsePlace("/buscar", "?q=cupos")).toEqual({
      page: "casos",
      query: { q: "cupos", ver: "noticias" },
    });
    expect(parsePlace("/alzas", "?place=13")).toEqual({
      page: "lugares",
      query: { place: "13", ver: "denuncias" },
    });
    expect(parsePlace("/donde", "?place=13")).toEqual({
      page: "lugares",
      query: { place: "13" },
    });
    expect(parsePlace("/empresas", "?place=13")).toEqual({
      page: "seguimiento",
      query: { place: "13" },
    });
    expect(parsePlace("/resumen", "?place=13")).toEqual({
      page: "hoy",
      query: { place: "13" },
    });
  });

  test("a path the app does not know opens the main screen", () => {
    for (const path of ["/red", "/hechos/abc", "/hechos/0", "/noticias"])
      expect(parsePlace(path, "")).toEqual({ page: "hoy" });
  });
});
