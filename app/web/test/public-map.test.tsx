import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";

import { PublicMap } from "../src/map/PublicMap.tsx";

// The card and its numbers are under test, not the WebGL canvas.
vi.mock("maplibre-gl", () => ({
  setWorkerUrl() {},
  NavigationControl: class {},
  Map: class {
    touchZoomRotate = { disableRotation() {} };
    addControl() {}
    on() {}
    resize() {}
    remove() {}
  },
}));

const SERIES: Record<string, unknown> = {
  "sidpol.json": {
    built: "2026-11-20",
    months: ["2026-08", "2026-09", "2026-10"],
    modalities: [
      { name: "Extorsión", file: "sidpol-extorsion.json", total: 9 },
      { name: "Robo", file: "sidpol-robo.json", total: 30 },
    ],
  },
  "population.json": { years: [2026], rows: { "150101": [1000] } },
  "districts.geojson": { type: "FeatureCollection", features: [] },
  "sidpol-robo.json": { rows: { "150101": [10, 10, 10] } },
  "turnos.json": {
    built: "2026-11-20",
    months: ["2026-09", "2026-10"],
    shifts: ["madrugada", "mañana", "tarde", "noche"],
    modalities: [{ name: "Robo", file: "turnos-robo.json" }],
  },
  "turnos-robo.json": {
    rows: {
      "150101": [
        [0, 5, 0, 5],
        [0, 0, 0, 10],
      ],
    },
  },
};

let asked: string[] = [];

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

test("/mapa opens the asked modality with its shift split and no session", async () => {
  asked = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    const name = url.replace("/api/v1/series/", "");
    return name in SERIES
      ? Response.json(SERIES[name])
      : new Response(null, { status: 404 });
  });
  await import("../src/map/MapPage.tsx");
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  root.render(<PublicMap search="?modalidad=Robo" />);

  await vi.waitFor(() => expect(el.textContent).toContain("Por turno"));
  // The modality select comes first, before the period.
  expect(el.querySelector("select")?.value).toBe("Robo");
  expect(el.textContent).toContain("Noche75 % (15)");
  expect(el.textContent).toContain("Mañana25 % (5)");
  expect(el.textContent).toContain("set 2026 – oct 2026");
  expect(el.querySelector("a")?.getAttribute("href")).toBe("/");
  expect(asked.every((u) => u.startsWith("/api/v1/series/"))).toBe(true);
  root.unmount();
});
