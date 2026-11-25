import { describe, expect, test } from "vitest";

import { parsePlace, placeUrl, type Place } from "../src/router.ts";

describe("router", () => {
  test("every place survives a trip through its URL", () => {
    const places: Place[] = [
      { page: "vistas" },
      { page: "vistas", domain: "crimen-organizado", code: "crimen" },
      { page: "red" },
      { page: "red", area: "el-nino" },
      { page: "red", node: 42 },
      { page: "mapa" },
      { page: "mapa", modalidad: "Extorsión" },
      { page: "revision" },
      { page: "gestion" },
      { page: "manual" },
    ];
    for (const place of places) {
      const url = new URL(placeUrl(place), "https://o.example");
      expect(parsePlace(url.pathname, url.search)).toEqual(place);
    }
  });

  test("a path the app does not know opens Vistas", () => {
    expect(parsePlace("/graph", "")).toEqual({ page: "vistas" });
    expect(parsePlace("/red/abc", "")).toEqual({ page: "red" });
    expect(parsePlace("/red/0", "")).toEqual({ page: "red" });
  });
});
