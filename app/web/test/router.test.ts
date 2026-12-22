import { describe, expect, test } from "vitest";

import { parsePlace, placeUrl, type Place } from "../src/router.ts";

describe("router", () => {
  test("every place survives a trip through its URL", () => {
    const places: Place[] = [
      { page: "grupos" },
      { page: "grupos", query: { crime: "extorsion", order: "last" } },
      { page: "grupos", id: 42 },
      { page: "hechos" },
      { page: "hechos", query: { place: "1301", from: "2026-01-01" } },
      { page: "hechos", id: 7 },
      { page: "buscar", query: { q: "La Nueva Jauría" } },
      { page: "noticias", id: 9 },
      { page: "mapa", query: { modalidad: "Extorsión" } },
      { page: "usuarios" },
    ];
    for (const place of places) {
      const url = new URL(placeUrl(place), "https://o.example");
      expect(parsePlace(url.pathname, url.search)).toEqual(place);
    }
  });

  test("a path the app does not know opens the nearest list", () => {
    expect(parsePlace("/red", "")).toEqual({ page: "grupos" });
    expect(parsePlace("/hechos/abc", "")).toEqual({ page: "hechos" });
    expect(parsePlace("/hechos/0", "")).toEqual({ page: "hechos" });
    expect(parsePlace("/noticias", "")).toEqual({ page: "buscar" });
  });
});
