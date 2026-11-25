import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";

import { App } from "../src/App.tsx";
import { Gate } from "../src/auth/Gate.tsx";
import { GestionPage } from "../src/pages/Gestion.tsx";
import { RedPage } from "../src/pages/Red.tsx";
import { RevisionPage } from "../src/pages/Revision.tsx";
import { VistasPage, weekBars } from "../src/pages/Vistas.tsx";

type Req = { url: string; body?: string; contentType?: string };

let captured: Req[] = [];

function installFetch(routes: [RegExp, unknown, number?][]) {
  captured = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    captured.push({
      url,
      body: typeof init?.body === "string" ? init.body : undefined,
      contentType: (init?.headers as Record<string, string>)?.["content-type"],
    });
    const hit = routes.find(([re]) => re.test(url));
    return Response.json(hit?.[1] ?? {}, { status: hit?.[2] ?? 200 });
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  history.replaceState(null, "", "/");
  localStorage.clear();
});

function render() {
  const el = document.createElement("div");
  document.body.appendChild(el);
  return { el, root: createRoot(el) };
}

function button(el: HTMLElement, text: string): HTMLButtonElement | undefined {
  return [...el.querySelectorAll("button")].find((b) => b.textContent === text);
}

const ME_URL = /\/api\/v1\/me$/;
const CATALOGS = {
  node_types: [
    { domain: "crimen-organizado", code: "organization", name: "Org" },
  ],
  edge_types: [],
  confidence_levels: [],
};

const CRIMEN_SUMMARY = {
  figures: {
    stories: 120,
    storiesThisMonth: 12,
    pending: 7,
    nodes: 40,
    edges: 15,
    reviewedEdges: 6,
  },
  storiesByWeek: [],
  factsByType: [{ type: "extorsion", count: 3 }],
  actors: [
    {
      id: 1,
      name: "Clan Norte",
      type: "organization",
      degree: 4,
      reviewed: 1,
    },
  ],
  recent: [
    {
      id: 9,
      ref: "https://diario.pe/nota",
      outlet: "Diario",
      published: "2026-11-20",
      title: "Capturan a cabecilla",
      reviewed: true,
    },
  ],
};

describe("web ui", () => {
  test("a reader's nav holds only the pages a reader can use", async () => {
    installFetch([
      [ME_URL, { user: { email: "a@b.c", role: "reader" }, mode: "local" }],
      [/\/api\/v1\/views$/, { views: [] }],
      [
        /\/api\/v1\/network$/,
        { nodes: 40, edges: 15, reviewed: 6, dataAsOf: "2026-11-24" },
      ],
      [/\/api\/v1\/network\/nodes/, { nodes: [] }],
    ]);
    history.replaceState(null, "", "/gestion");
    const { el, root } = render();
    root.render(
      <Gate>
        {(session, logout) => <App session={session} logout={logout} />}
      </Gate>,
    );
    const nav = () =>
      [...el.querySelectorAll(".nav button")].map((b) => b.textContent);
    await vi.waitFor(() => expect(nav()).toEqual(["Vistas", "Red", "Mapa"]));
    // A link to a page beyond the role lands on Vistas, not on a refusal.
    expect(el.querySelector(".nav [aria-current=page]")?.textContent).toBe(
      "Vistas",
    );
    await vi.waitFor(() =>
      expect(el.querySelector(".data-as-of")?.textContent).toBe(
        "Datos al 24 de noviembre de 2026",
      ),
    );

    button(el, "Red")!.click();
    await vi.waitFor(() => expect(location.pathname).toBe("/red"));
    expect(el.querySelector("h1")?.textContent).toBe("Red");
    expect(el.textContent).toContain(
      "40 nodos y 15 vínculos, de los cuales 6 están revisados.",
    );
    root.unmount();
  });

  test("an admin's nav reaches review, the manual and the catalog", async () => {
    installFetch([
      [ME_URL, { user: { email: "a@b.c", role: "admin" }, mode: "local" }],
      [/\/api\/v1\/views$/, { views: [] }],
    ]);
    const { el, root } = render();
    root.render(
      <Gate>
        {(session, logout) => <App session={session} logout={logout} />}
      </Gate>,
    );
    await vi.waitFor(() =>
      expect(
        [...el.querySelectorAll(".nav button")].map((b) => b.textContent),
      ).toEqual(["Vistas", "Red", "Mapa", "Revisión", "Manual", "Gestión"]),
    );
    root.unmount();
  });

  test("Red lists the most connected, then searches what the reader types", async () => {
    installFetch([
      [/\/api\/v1\/network\/nodes\?.*q=/, { nodes: [] }],
      [
        /\/api\/v1\/network\/nodes/,
        {
          nodes: [
            {
              id: 1,
              name: "Clan Norte",
              type: "organization",
              departamento: "La Libertad",
              degree: 4,
              reviewed: 1,
              domains: ["crimen-organizado"],
              alias: null,
            },
          ],
        },
      ],
    ]);
    const go = vi.fn();
    const { el, root } = render();
    root.render(<RedPage go={go} area="crimen-organizado" totals={null} />);

    await vi.waitFor(() => expect(el.textContent).toContain("Clan Norte"));
    expect(captured.at(-1)!.url).toBe(
      "/api/v1/network/nodes?domain=crimen-organizado",
    );
    const link = [
      ...el.querySelectorAll<HTMLAnchorElement>(".node-list a.node-row"),
    ][0]!;
    expect(link.getAttribute("href")).toBe("/red/1");
    expect(el.textContent).toContain("Organización · La Libertad");
    link.click();
    expect(go).toHaveBeenLastCalledWith({ page: "red", node: 1 });

    const input = el.querySelector<HTMLInputElement>("input[type=search]")!;
    const set = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!;
    set.call(input, "zzz");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await vi.waitFor(() =>
      expect(el.textContent).toContain(
        "No hay actores, lugares ni alias que coincidan con «zzz»",
      ),
    );
    expect(captured.at(-1)!.url).toBe(
      "/api/v1/network/nodes?domain=crimen-organizado&q=zzz",
    );
    root.unmount();
  });

  test("a profile groups relations as sentences and shows their sources", async () => {
    const evidence = {
      edgeId: 10,
      documentId: 9,
      ref: "https://diario.pe/nota",
      outlet: "Diario",
      published: "2026-11-20",
      title: "Capturan a cabecilla",
      restricted: false,
      confidence: "prensa",
      rank: 3,
      reviewed: true,
      excerpt: "El clan cobraba cupos en el puerto.",
    };
    installFetch([
      [
        /\/api\/v1\/nodes\/1$/,
        {
          node: {
            id: 1,
            name: "Clan Norte",
            type: "organization",
            departamento: "La Libertad",
            ubigeo: null,
            notes: null,
            domains: ["crimen-organizado"],
            aliases: ["Los del Norte"],
            attributes: [],
          },
          relations: [
            {
              id: 10,
              typeDomain: "crimen-organizado",
              type: "OPERATES_IN",
              direction: "out",
              other: {
                id: 2,
                name: "Trujillo",
                type: "place",
                departamento: "La Libertad",
              },
              validFrom: null,
              validTo: null,
              confidence: "prensa",
              rank: 3,
              reviewed: true,
              evidence: [evidence],
            },
            {
              id: 11,
              typeDomain: "crimen-organizado",
              type: "LEADS",
              direction: "in",
              other: {
                id: 3,
                name: "Alias Gordo",
                type: "person",
                departamento: null,
              },
              validFrom: null,
              validTo: null,
              confidence: "prensa",
              rank: 3,
              reviewed: false,
              evidence: [
                {
                  ...evidence,
                  edgeId: 11,
                  documentId: null,
                  title: null,
                  reviewed: false,
                },
              ],
            },
          ],
        },
      ],
      [
        /\/api\/v1\/catalogs$/,
        {
          ...CATALOGS,
          confidence_levels: [
            {
              domain: "crimen-organizado",
              code: "judicial",
              rank: 1,
              criterion: "Sentencia firme o resolución judicial.",
            },
            {
              domain: "crimen-organizado",
              code: "prensa",
              rank: 3,
              criterion: "Nota de un medio.",
            },
          ],
        },
      ],
    ]);
    const go = vi.fn();
    const { el, root } = render();
    root.render(<RedPage go={go} node={1} totals={null} />);

    await vi.waitFor(() =>
      expect(el.querySelector("h1")?.textContent).toBe("Clan Norte"),
    );
    expect(el.textContent).toContain("También conocido como: Los del Norte");
    await vi.waitFor(() =>
      expect(el.querySelector(".answer")?.textContent).toBe(
        "2 relaciones: 1 revisada y 1 sin revisar. Ninguna relación revisada tiene aún confianza Judicial.",
      ),
    );
    expect(el.textContent).toContain("Sentencia firme o resolución judicial.");
    const headings = [...el.querySelectorAll(".relation-group h2")].map(
      (h) => h.textContent,
    );
    expect(headings).toEqual(["Clan Norte opera en", "Dirige Clan Norte"]);
    expect(el.querySelector(".relation .status.unreviewed")?.textContent).toBe(
      "Sin revisar",
    );
    // Sources stay folded until the reader asks for them.
    expect(el.textContent).not.toContain("Capturan a cabecilla");
    for (const fold of [...el.querySelectorAll("button")].filter(
      (b) => b.textContent === "Ver 1 fuente",
    ))
      fold.click();
    await vi.waitFor(() =>
      expect(el.textContent).toContain("Capturan a cabecilla"),
    );
    expect(el.textContent).toContain("Fuente eliminada");
    // One SVG link per neighbour steps to its profile.
    expect(el.querySelectorAll(".ego-node")).toHaveLength(2);
    expect(el.querySelector(".unreviewed .ego-edge")).not.toBeNull();
    root.unmount();
  });

  test("a merged-away node explains itself instead of failing", async () => {
    installFetch([[/\/api\/v1\/nodes\/7$/, { error: "not_found" }, 404]]);
    const { el, root } = render();
    root.render(<RedPage go={vi.fn()} node={7} totals={null} />);
    await vi.waitFor(() =>
      expect(el.textContent).toContain("Pudo fusionarse con otro"),
    );
    expect(el.querySelector(".back-link")?.getAttribute("href")).toBe("/red");
    root.unmount();
  });

  test("reviewer can page beyond the first hundred mentions", async () => {
    const row = (id: number) => ({
      id,
      proposedName: `Nombre ${id}`,
      proposedType: "organization",
      excerpt: "contexto",
      status: "proposed",
      nodeId: null,
      nodeName: null,
      documentTitle: "Nota",
      documentOutlet: "Medio",
      documentPublished: "2026-11-25",
      domain: "crimen-organizado",
    });
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.includes("/catalogs")) return Response.json(CATALOGS);
      if (url.includes("/review/summary")) return Response.json({});
      if (url.includes("/review/mentions"))
        return Response.json({
          mentions: url.includes("page=1")
            ? [row(101)]
            : Array.from({ length: 100 }, (_, i) => row(i)),
        });
      return Response.json({});
    });
    const { el, root } = render();
    root.render(<RevisionPage me={{ email: "a@b.c", role: "analyst" }} />);
    await vi.waitFor(() => expect(el.textContent).toContain("Nombre 0"));
    expect(button(el, "Siguiente")?.disabled).toBe(false);
    button(el, "Siguiente")!.click();
    await vi.waitFor(() => expect(el.textContent).toContain("Nombre 101"));
    expect(el.textContent).toContain("Página 2");
    expect(el.textContent).not.toContain("Nombre 0");
    button(el, "Anterior")!.click();
    await vi.waitFor(() => expect(el.textContent).toContain("Nombre 0"));
    root.unmount();
  });

  test("an analyst sees review actions and the CSV upload posts raw text", async () => {
    installFetch([
      [
        /\/api\/v1\/review\/documents\/closed/,
        { added: 1, skipped: 0, errors: [] },
      ],
      [/\/api\/v1\/review\/summary/, {}],
      [/\/api\/v1\/catalogs/, CATALOGS],
      [/\/api\/v1\/review\/mentions/, { mentions: [] }],
      [/\/api\/v1\/review\/documents/, { documents: [] }],
    ]);
    const me = { email: "a@b.c", role: "analyst" };
    const { el, root } = render();
    root.render(<RevisionPage me={me} />);

    const tab = await vi.waitFor(() => {
      const found = button(el, "Documentos");
      expect(found).toBeDefined();
      return found!;
    });
    tab.click();

    const input = await vi.waitFor(() => {
      const found = el.querySelector<HTMLInputElement>('input[type="file"]');
      expect(found).not.toBeNull();
      return found!;
    });
    const csv = "titulo,texto,fecha,fuente\nTítulo,Texto,2025-01-01,Fuente\n";
    const picked = new DataTransfer();
    picked.items.add(new File([csv], "datos.csv", { type: "text/csv" }));
    input.files = picked.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));

    const post = await vi.waitFor(() => {
      const found = captured.find((r) => r.url.includes("documents/closed"));
      expect(found).toBeDefined();
      return found!;
    });
    expect(post.body).toBe(csv);
    expect(post.contentType).toBe("text/csv");
    await vi.waitFor(() => expect(el.textContent).toContain("1 nuevos"));
    root.unmount();
  });

  test("an analyst validates a harvested fact at the suggested confidence", async () => {
    installFetch([
      [/\/api\/v1\/review\/evidence\/validate/, { done: [7], failed: [] }],
      [/\/api\/v1\/review\/summary/, { evidence: 1 }],
      [/\/api\/v1\/catalogs/, CATALOGS],
      [/\/api\/v1\/review\/mentions/, { mentions: [] }],
      [
        /\/api\/v1\/review\/evidence/,
        {
          evidence: [
            {
              id: 7,
              edgeId: 3,
              domain: "crimen-organizado",
              type: "OPERATES_IN",
              sourceName: "Los Pulpos",
              targetName: "Trujillo",
              suggested: "prensa",
              excerpt: "operan en Trujillo",
              documentRef: "https://example.org/n",
              documentTitle: "Nota",
              documentOutlet: "Medio",
              documentPublished: "2025-03-01",
            },
          ],
        },
      ],
    ]);
    const { el, root } = render();
    root.render(<RevisionPage me={{ email: "a@b.c", role: "analyst" }} />);
    const tab = await vi.waitFor(() => {
      const found = button(el, "Hechos sin revisar1");
      expect(found).toBeDefined();
      return found!;
    });
    tab.click();
    const box = await vi.waitFor(() => {
      const found = el.querySelector<HTMLInputElement>(
        'input[aria-label^="Seleccionar Los Pulpos"]',
      );
      expect(found).not.toBeNull();
      return found!;
    });
    box.click();
    await vi.waitFor(() => expect(button(el, "Validar")).toBeDefined());
    button(el, "Validar")!.click();
    const post = await vi.waitFor(() => {
      const found = captured.find((r) => r.url.includes("evidence/validate"));
      expect(found).toBeDefined();
      return found!;
    });
    expect(JSON.parse(post.body!)).toEqual({ ids: [7] });
    root.unmount();
  });

  test("Gestión shows the catalog in Spanish and an admin adds a feed", async () => {
    installFetch([
      [
        /\/api\/v1\/catalogs/,
        {
          node_types: [
            {
              domain: "crimen-organizado",
              code: "organization",
              parent: null,
              colour: "#a33",
            },
          ],
          edge_types: [],
          confidence_levels: [
            {
              domain: "crimen-organizado",
              code: "prensa",
              rank: 3,
              criterion: "Reportaje periodístico.",
              lineStyle: "dashed",
            },
          ],
        },
      ],
      [
        /\/api\/v1\/sources/,
        {
          sources: [
            {
              id: 1,
              outlet: "Diario Costero",
              url: "https://costero.pe/rss",
              backfill: false,
              active: true,
              documents: 4,
              latest: "2026-11-20",
            },
          ],
        },
      ],
    ]);
    const session = {
      user: { email: "a@b.c", role: "admin" as const },
      mode: "local" as const,
    };
    const { el, root } = render();
    root.render(<GestionPage session={session} />);

    await vi.waitFor(() => expect(el.textContent).toContain("Organización"));
    expect(el.textContent).toContain("Crimen organizado");
    expect(el.textContent).toContain("Prensa");
    expect(el.textContent).not.toContain("organization");
    expect(button(el, "Personas")).toBeUndefined();

    button(el, "Fuentes")!.click();
    await vi.waitFor(() => expect(el.textContent).toContain("Diario Costero"));
    expect(button(el, "Pausar")).toBeDefined();

    const [outlet, url] = el.querySelectorAll<HTMLInputElement>(
      "form input:not([type=checkbox])",
    );
    const type = (input: HTMLInputElement, value: string) => {
      const set = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!;
      set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    type(outlet!, "Radio Andina");
    type(url!, "https://andina.pe/rss");
    button(el, "Agregar fuente")!.click();

    const post = await vi.waitFor(() => {
      const found = captured.find((r) => r.body?.includes("Radio Andina"));
      expect(found).toBeDefined();
      return found!;
    });
    expect(JSON.parse(post.body!)).toEqual({
      outlet: "Radio Andina",
      url: "https://andina.pe/rss",
      backfill: false,
    });
    root.unmount();
  });

  test("a new node starts at the mention's proposed type", async () => {
    const mention = (id: number, name: string, proposedType: string) => ({
      id,
      proposedName: name,
      proposedType,
      excerpt: "",
      status: "pending",
      nodeId: null,
      nodeName: null,
      documentTitle: "Nota",
      documentOutlet: "Diario",
      documentPublished: "2026-11-24",
      domain: "crimen-organizado",
    });
    installFetch([
      [/\/api\/v1\/review\/summary/, {}],
      [
        /\/api\/v1\/catalogs/,
        {
          ...CATALOGS,
          node_types: [
            ...CATALOGS.node_types,
            { domain: "crimen-organizado", code: "place", name: "Lugar" },
          ],
        },
      ],
      [/candidates/, { candidates: [] }],
      [/\/api\/v1\/review\/mentions\/create/, { done: 1, errors: [] }],
      [
        /\/api\/v1\/review\/mentions/,
        {
          mentions: [
            mention(1, "Los Pulpos", "organization"),
            mention(2, "Trujillo", "place"),
          ],
        },
      ],
    ]);
    const { el, root } = render();
    root.render(<RevisionPage me={{ email: "a@b.c", role: "analyst" }} />);

    const tick = (name: string) =>
      el
        .querySelector<HTMLInputElement>(`[aria-label="Seleccionar ${name}"]`)!
        .click();
    const typeSelect = () =>
      el.querySelector('[aria-label="Detalle de mención"] select') as {
        value: string;
      } | null;

    await vi.waitFor(() =>
      expect(el.querySelector('[aria-label="Seleccionar Trujillo"]')).not.toBe(
        null,
      ),
    );
    tick("Los Pulpos");
    await vi.waitFor(() => expect(typeSelect()?.value).toBe("organization"));

    tick("Los Pulpos");
    tick("Trujillo");
    await vi.waitFor(() => expect(typeSelect()?.value).toBe("place"));

    button(el, "Crear y vincular")!.click();
    const post = await vi.waitFor(() => {
      const found = captured.find((r) => r.url.includes("mentions/create"));
      expect(found).toBeDefined();
      return found!;
    });
    expect(JSON.parse(post.body!)).toEqual({
      ids: [2],
      type: "place",
      name: "Trujillo",
    });
    root.unmount();
  });

  test("a view sums up its domain and opens the red and the map with it", async () => {
    installFetch([
      [
        /\/api\/v1\/views$/,
        {
          views: [
            {
              domain: "crimen-organizado",
              code: "crimen",
              name: "Crimen organizado",
              description: "Las organizaciones y sus hechos.",
              series: "Extorsión",
              month: 12,
            },
            {
              domain: "el-nino",
              code: "el-nino",
              name: "Fenómeno El Niño",
              description: "",
              series: null,
              month: 1,
            },
          ],
        },
      ],
      [/\/api\/v1\/views\/crimen-organizado\/crimen$/, CRIMEN_SUMMARY],
      [
        /\/api\/v1\/series\/sidpol\.json$/,
        {
          built: "2026-11-01",
          months: ["2026-09", "2026-10"],
          modalities: [
            { name: "Extorsión", file: "sidpol-extorsion.json", total: 9 },
          ],
        },
      ],
      [
        /\/api\/v1\/series\/sidpol-extorsion\.json$/,
        { rows: { "150101": [2, 3], "150102": [1, 3] } },
      ],
    ]);
    const go = vi.fn();
    const { el, root } = render();
    root.render(
      <VistasPage me={{ email: "a@b.c", role: "analyst" }} go={go} />,
    );

    await vi.waitFor(() => expect(el.textContent).toContain("Clan Norte"));
    expect(el.querySelector("h1")?.textContent).toBe("Crimen organizado");
    expect(el.textContent).toContain("Organización");
    expect(el.textContent).toContain("Capturan a cabecilla");
    expect(el.textContent).not.toContain("organization");
    await vi.waitFor(() => expect(el.textContent).toContain("Fuente: SIDPOL"));
    expect(el.textContent).toContain("Total: 9.");
    expect(el.querySelector(".answer")?.textContent).toBe(
      "6 denuncias de extorsión en octubre, +100 % frente a setiembre. Clan Norte es el actor con más relaciones: 4, 1 revisada.",
    );

    const link = (text: string) =>
      [...el.querySelectorAll("a")].find((a) => a.textContent === text)!;
    const actor = el.querySelector<HTMLAnchorElement>(".actor-row")!;
    expect(actor.getAttribute("href")).toBe("/red/1");
    actor.click();
    expect(go).toHaveBeenLastCalledWith({ page: "red", node: 1 });
    link("Ver por departamento en el mapa").click();
    expect(go).toHaveBeenLastCalledWith({
      page: "mapa",
      modalidad: "Extorsión",
    });
    link("Abrir la red del área").click();
    expect(go).toHaveBeenLastCalledWith({
      page: "red",
      area: "crimen-organizado",
    });
    expect(el.textContent).toContain("7 notas del área esperan revisión");
    link("Ir a Revisión").click();
    expect(go).toHaveBeenLastCalledWith({ page: "revision" });
    const rail = [...el.querySelectorAll<HTMLAnchorElement>(".rail-item")];
    expect(rail.map((a) => a.textContent)).toEqual([
      "Crimen organizado12 notas nuevas este mes",
      "Fenómeno El Niño1 nota nueva este mes",
    ]);
    rail[1]!.click();
    expect(go).toHaveBeenLastCalledWith({
      page: "vistas",
      domain: "el-nino",
      code: "el-nino",
    });
    root.unmount();
  });

  test("the URL picks the view, and the last one opened is the default", async () => {
    installFetch([
      [
        /\/api\/v1\/views$/,
        {
          views: [
            {
              domain: "a",
              code: "a",
              name: "Vista A",
              description: "",
              series: null,
              month: 0,
            },
            {
              domain: "b",
              code: "b",
              name: "Vista B",
              description: "",
              series: null,
              month: 0,
            },
          ],
        },
      ],
      [
        /\/api\/v1\/views\/[ab]\/[ab]$/,
        {
          figures: {
            stories: 0,
            storiesThisMonth: 0,
            pending: 0,
            nodes: 0,
            edges: 0,
            reviewedEdges: 0,
          },
          storiesByWeek: [],
          factsByType: [],
          actors: [],
          recent: [],
        },
      ],
    ]);
    const first = render();
    first.root.render(
      <VistasPage me={null} go={vi.fn()} domain="b" code="b" />,
    );
    await vi.waitFor(() =>
      expect(first.el.querySelector("h1")?.textContent).toBe("Vista B"),
    );
    first.root.unmount();

    const again = render();
    again.root.render(<VistasPage me={null} go={vi.fn()} />);
    await vi.waitFor(() =>
      expect(again.el.querySelector("h1")?.textContent).toBe("Vista B"),
    );
    again.root.unmount();
  });

  test("the analyst's summary reaches the printable cover and the button calls print", async () => {
    installFetch([
      [
        /\/api\/v1\/views$/,
        {
          views: [
            {
              domain: "crimen-organizado",
              code: "crimen",
              name: "Crimen organizado",
              description: "Las organizaciones y sus hechos.",
              series: "Extorsión",
              month: 12,
            },
          ],
        },
      ],
      [/\/api\/v1\/views\/crimen-organizado\/crimen$/, CRIMEN_SUMMARY],
      [
        /\/api\/v1\/series\/sidpol\.json$/,
        {
          built: "2026-11-01",
          months: ["2026-09", "2026-10"],
          modalities: [
            { name: "Extorsión", file: "sidpol-extorsion.json", total: 9 },
          ],
        },
      ],
      [
        /\/api\/v1\/series\/sidpol-extorsion\.json$/,
        { rows: { "150101": [2, 3], "150102": [1, 3] } },
      ],
    ]);
    const print = vi.fn();
    vi.stubGlobal("print", print);
    const { el, root } = render();
    root.render(
      <VistasPage me={{ email: "a@b.c", role: "analyst" }} go={vi.fn()} />,
    );

    await vi.waitFor(() => expect(el.textContent).toContain("Clan Norte"));
    button(el, "Imprimir informe")!.click();
    expect(el.querySelector<HTMLDialogElement>("dialog")!.open).toBe(true);
    const notes = el.querySelector<HTMLTextAreaElement>("#vista-notes")!;
    const set = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!;
    set.call(notes, "La extorsión sube en el norte.");
    notes.dispatchEvent(new Event("input", { bubbles: true }));

    const cover = el.querySelector(".report-cover")!;
    await vi.waitFor(() =>
      expect(cover.textContent).toContain("La extorsión sube en el norte."),
    );
    expect(cover.querySelector("h1")?.textContent).toBe("Crimen organizado");
    expect(cover.textContent).toContain("Impreso el");

    button(el, "Imprimir")!.click();
    expect(print).toHaveBeenCalledOnce();
    expect(el.querySelector<HTMLDialogElement>("dialog")!.open).toBe(false);
    root.unmount();
  });

  test("the weekly chart counts back twelve Mondays and fills empty weeks", () => {
    const bars = weekBars(
      [
        { week: "2026-11-23", count: 5 },
        { week: "2026-09-07", count: 2 },
      ],
      new Date("2026-11-25T12:00:00Z"),
    );
    expect(bars).toHaveLength(12);
    expect(bars[0]!.value).toBe(2);
    expect(bars[11]!.value).toBe(5);
    expect(bars.slice(1, 11).every((b) => b.value === 0)).toBe(true);
  });
});
