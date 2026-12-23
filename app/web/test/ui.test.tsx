import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { Act, Group, Profile } from "../src/api.ts";
import { App } from "../src/App.tsx";
import type { Role } from "../src/auth/session.ts";

type Req = { method: string; url: string; body?: unknown };

const ACT: Act = {
  id: 5,
  crime: "extorsion",
  outcome: "captura",
  date: "2026-11-20",
  dated: 0,
  ubigeo: "130102",
  summary: "Capturan a dos personas que cobraban cupos.",
  method: "Amenazas por WhatsApp",
  weapon: null,
  target: "transporte",
  spot: "Mercado Modelo",
  people: { detenidos: 2, cabecillas: 1 },
  stories: 2,
  groups: [{ id: 1, name: "Los Pulpos", role: "autor" }],
};

const group = (id: number, name: string, last: string): Group => ({
  id,
  name,
  acts: 10 - id,
  mentions: 1,
  first: "2025-01-02",
  last,
  crimes: [["extorsion", 3]],
  places: [["130102", 3]],
});

const PROFILE: Profile = {
  group: { id: 1, name: "Los Pulpos", hidden: 0 },
  spellings: [{ id: 3, name: "Pulpos de Trujillo" }],
  similar: [2],
  places: [["130102", 1]],
  crimes: [["extorsion", 1]],
  targets: [["transporte", 1]],
  months: [["2026-11", 1]],
  related: [{ id: 2, name: "La Nueva Jauría", acts: 1, rival: 1 }],
  acts: [{ ...ACT, role: "autor" }],
};

// The outlines of the map are left out, so no test needs WebGL.
const ANSWERS: [RegExp, unknown][] = [
  [/^\/status$/, { stories: 9, waiting: 1200, acts: 1, latest: "2026-12-21" }],
  [
    /^\/places$/,
    {
      places: [
        { ubigeo: "13", name: "La Libertad" },
        { ubigeo: "1301", name: "Trujillo" },
        { ubigeo: "130102", name: "El Porvenir" },
      ],
    },
  ],
  [
    /^\/groups(\?|$)/,
    {
      groups: [
        group(1, "Los Pulpos", "2026-10-01"),
        group(2, "La Nueva Jauría", "2026-12-01"),
      ],
    },
  ],
  [/^\/groups\/\d+$/, PROFILE],
  [
    /^\/acts\/summary/,
    {
      total: 1,
      places: [["130102", 1]],
      months: [["2026-11", 1]],
      crimes: [["extorsion", 1]],
    },
  ],
  [
    /^\/acts\/5$/,
    {
      act: ACT,
      sources: [
        {
          id: 8,
          url: "https://diario.example/nota",
          outlet: "Diario",
          title: "Caen dos por cupos",
          published: "2026-11-20",
          quotes: ["Serían de la banda «Los Pulpos»."],
        },
      ],
    },
  ],
  [/^\/acts/, { acts: [ACT], page: 50 }],
];

let requests: Req[];
let root: Root;
let el: HTMLElement;

beforeEach(() => {
  requests = [];
  vi.stubGlobal("scrollTo", () => {});
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = url.replace("/api/v1", "");
    const method = init?.method ?? "GET";
    requests.push({
      method,
      url: path,
      body: init?.body ? JSON.parse(init.body as string) : undefined,
    });
    if (method !== "GET") return Response.json({});
    const answer = ANSWERS.find(([re]) => re.test(path))?.[1];
    return Response.json(answer ?? {}, { status: answer ? 200 : 404 });
  });
  el = document.body.appendChild(document.createElement("div"));
  root = createRoot(el);
});

afterEach(() => {
  root.unmount();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function open(path: string, role: Role = "reader") {
  history.replaceState(null, "", path);
  root.render(
    <App
      session={{ user: { email: "a@b.c", role }, login: true }}
      logout={() => {}}
    />,
  );
}

const texts = (selector: string) =>
  [...el.querySelectorAll(selector)].map((n) => n.textContent);
const click = (selector: string, text: string) =>
  [...el.querySelectorAll<HTMLElement>(selector)]
    .find((n) => n.textContent === text)!
    .click();
const until = (check: () => void) => vi.waitFor(check);

function choose(label: string, value: string) {
  const field = [...el.querySelectorAll("label")].find((l) =>
    l.textContent!.startsWith(label),
  )!;
  const select = field.querySelector("select")!;
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("web ui", () => {
  test("a role sees the pages and actions it can use", async () => {
    open("/usuarios");
    // A link to a page beyond the role lands on Grupos, not on a refusal.
    await until(() => expect(texts("h1")).toEqual(["Grupos criminales"]));
    expect(texts(".nav a")).toEqual([
      "Grupos",
      "Hechos",
      "Buscar",
      "Denuncias",
    ]);
    await until(() =>
      expect(texts(".coverage")[0]).toMatch(
        /21 dic.* 2026 · 1,200 por analizar/,
      ),
    );

    await until(() => expect(texts(".name a")).toContain("Los Pulpos"));
    click("a", "Los Pulpos");
    await until(() => expect(texts("h1")).toEqual(["Los Pulpos"]));
    expect(location.pathname).toBe("/grupos/1");
    expect(texts("button")).not.toContain("No es un grupo");
  });

  test("groups are filtered, ordered and found by name", async () => {
    open("/");
    await until(() =>
      expect(texts(".name")).toEqual(["Los Pulpos", "La Nueva Jauría"]),
    );
    await until(() => expect(texts("option")).toContain("La Libertad"));
    choose("Departamento", "13");
    await until(() =>
      expect(requests.map((r) => r.url)).toContain("/groups?place=13"),
    );
    choose("Orden", "last");
    await until(() =>
      expect(texts(".name")).toEqual(["La Nueva Jauría", "Los Pulpos"]),
    );
    expect(location.search).toBe("?place=13&order=last");

    const name = el.querySelector<HTMLInputElement>("input[type=search]")!;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(name, "jauria");
    name.dispatchEvent(new Event("input", { bubbles: true }));
    await until(() => expect(texts(".name")).toEqual(["La Nueva Jauría"]));
  });

  test("an act shows its place, its doubt about the date and its sources", async () => {
    open("/hechos?place=130102");
    await until(() => expect(texts(".act h3")).toHaveLength(1));
    await until(() =>
      expect(texts(".act h3")[0]).toContain(
        "Mercado Modelo. El Porvenir, Trujillo, La Libertad",
      ),
    );
    expect(texts(".act-method")).toContain(
      "Personas: 2 detenidos, 1 presunto cabecilla",
    );
    expect(texts(".act-date")[0]).toContain("publicación");
    // The map asks for the whole province, the list for the district.
    const asked = requests.map((r) => r.url);
    expect(asked).toContain("/acts/summary?place=1301");
    expect(asked).toContain("/acts/summary?place=130102");

    click(".act button", "Ver 2 noticias");
    await until(() =>
      expect(texts(".sources a")).toEqual(["Caen dos por cupos", "Original"]),
    );
    expect(texts(".sources blockquote")).toEqual([
      "Serían de la banda «Los Pulpos».",
    ]);

    // A month's bar is a filter, and pressing it again lets it go.
    const month = () => el.querySelector<HTMLButtonElement>(".months button")!;
    month().click();
    await until(() =>
      expect(location.search).toBe(
        "?place=130102&from=2026-11-01&to=2026-11-30",
      ),
    );
    await until(() =>
      expect(month().getAttribute("aria-pressed")).toBe("true"),
    );
    month().click();
    await until(() => expect(location.search).toBe("?place=130102"));
  });

  test("an analyst joins, separates and hides a group", async () => {
    const patches = () => requests.filter((r) => r.method === "PATCH");
    open("/grupos/1", "analyst");
    await until(() => expect(texts("h1")).toEqual(["Los Pulpos"]));

    click("button", "Separar");
    await until(() =>
      expect(texts("output")[0]).toContain("Pulpos de Trujillo"),
    );
    click("button", "No es un grupo");
    click("button", "Unir con otro grupo");
    await until(() => expect(texts(".join li button")).toHaveLength(1));
    expect(texts(".join p")).toEqual(["Nombres parecidos"]);
    el.querySelector<HTMLButtonElement>(".join li button")!.click();
    await until(() =>
      expect(patches()).toEqual([
        { method: "PATCH", url: "/groups/3", body: { joined_to: null } },
        { method: "PATCH", url: "/groups/1", body: { hidden: true } },
        { method: "PATCH", url: "/groups/1", body: { joined_to: 2 } },
      ]),
    );
  });
});
