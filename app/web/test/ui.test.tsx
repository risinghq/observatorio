import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";

import { App } from "../src/App.tsx";
import { Gate } from "../src/auth/Gate.tsx";
import { GestionPage } from "../src/pages/Gestion.tsx";
import { RedPage } from "../src/pages/Red.tsx";
import { RevisionPage } from "../src/pages/Revision.tsx";
import { VistasPage, weekBars } from "../src/pages/Vistas.tsx";

const sigmaCalls = vi.hoisted(() => ({
  ctor: 0,
  order: 0,
  refresh: 0,
  handlers: new Map<string, (e: Record<string, unknown>) => void>(),
}));

// The focus test counts constructions and refreshes, so sigma is replaced
// with a recorder; the edge layer still draws on Chromium's real canvas.
vi.mock("sigma", () => ({
  default: class {
    constructor(graph: { order: number }) {
      sigmaCalls.ctor++;
      sigmaCalls.order = graph.order;
    }
    setSetting() {}
    on(name: string, fn: (e: Record<string, unknown>) => void) {
      sigmaCalls.handlers.set(name, fn);
    }
    getCamera() {
      return { on: () => {} };
    }
    refresh() {
      sigmaCalls.refresh++;
    }
    graphToViewport() {
      return { x: 0, y: 0 };
    }
    kill() {}
  },
}));

type Req = { url: string; body?: string; contentType?: string };

let captured: Req[] = [];

function installFetch(routes: [RegExp, unknown][]) {
  captured = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    captured.push({
      url,
      body: typeof init?.body === "string" ? init.body : undefined,
      contentType: (init?.headers as Record<string, string>)?.["content-type"],
    });
    const hit = routes.find(([re]) => re.test(url));
    return Response.json(hit?.[1] ?? {});
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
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

describe("web ui", () => {
  test("the real /me shape gives an admin the recompute control", async () => {
    installFetch([
      [ME_URL, { user: { email: "a@b.c", role: "admin" }, mode: "local" }],
      [
        /\/api\/v1\/review\//,
        { mentions: [], claims: [], pairs: [], documents: [] },
      ],
      [/\/api\/v1\/catalogs/, CATALOGS],
      [
        /\/api\/v1\/stats/,
        { nodes: 0, edges: 0, documents: 0, edgesByTopConfidence: {} },
      ],
      [/\/api\/v1\/nodes/, { nodes: [] }],
      [/\/api\/v1\/graph/, { nodes: [], edges: [] }],
      [/\/api\/v1\/views$/, { views: [] }],
    ]);
    const { el, root } = render();
    root.render(
      <Gate>
        {(session, logout) => <App session={session} logout={logout} />}
      </Gate>,
    );
    await vi.waitFor(() => expect(button(el, "Red")).toBeDefined());
    button(el, "Red")!.click();
    await vi.waitFor(() =>
      expect(el.textContent).toContain("Recalcular disposición"),
    );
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

  test("focus changes refresh sigma instead of rebuilding it", async () => {
    sigmaCalls.ctor = 0;
    sigmaCalls.order = 0;
    sigmaCalls.refresh = 0;
    sigmaCalls.handlers.clear();
    installFetch([
      [/\/api\/v1\/catalogs/, CATALOGS],
      [
        /\/api\/v1\/stats/,
        { nodes: 2, edges: 1, documents: 0, edgesByTopConfidence: {} },
      ],
      [
        /\/api\/v1\/nodes\/1/,
        {
          node: {
            id: 1,
            name: "A",
            type: "person",
            domains: ["crimen-organizado"],
            departamento: null,
            aliases: [],
            attributes: [],
          },
          nodes: [],
          edges: [],
        },
      ],
      [/\/api\/v1\/nodes/, { nodes: [] }],
      [
        /\/api\/v1\/graph/,
        {
          nodes: [
            {
              id: 1,
              name: "A",
              type: "person",
              domain: "crimen-organizado",
              degree: 1,
              colour: "#ffffff",
              x: 1,
              y: 1,
            },
            {
              id: 2,
              name: "B",
              type: "person",
              domain: "crimen-organizado",
              degree: 1,
              colour: "#ffffff",
              x: 2,
              y: 2,
            },
          ],
          edges: [
            { id: 1, source: 1, target: 2, confidence: { lineStyle: "solid" } },
          ],
        },
      ],
    ]);
    const { el, root } = render();
    root.render(<RedPage me={null} />);
    // Sigma is built once empty at mount and again when the graph arrives.
    await vi.waitFor(() => expect(sigmaCalls.order).toBe(2));
    const built = sigmaCalls.ctor;
    const refreshes = sigmaCalls.refresh;

    sigmaCalls.handlers.get("clickNode")!({ node: "1" });
    await vi.waitFor(() =>
      expect(sigmaCalls.refresh).toBeGreaterThan(refreshes),
    );
    expect(sigmaCalls.ctor).toBe(built);

    await vi.waitFor(() =>
      expect(captured.some((r) => r.url.includes("/api/v1/nodes/1"))).toBe(
        true,
      ),
    );
    expect(el.querySelector("canvas")).not.toBeNull();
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
            },
            {
              domain: "el-nino",
              code: "el-nino",
              name: "Fenómeno El Niño",
              description: "",
              series: null,
            },
          ],
        },
      ],
      [
        /\/api\/v1\/views\/crimen-organizado\/crimen$/,
        {
          figures: { stories: 120, pending: 7, nodes: 40, edges: 15 },
          storiesByWeek: [],
          factsByType: [{ type: "extorsion", count: 3 }],
          actors: [
            { id: 1, name: "Clan Norte", type: "organization", degree: 4 },
          ],
          recent: [
            {
              id: 9,
              ref: "https://diario.pe/nota",
              outlet: "Diario",
              published: "2026-11-20",
              title: "Capturan a cabecilla",
            },
          ],
        },
      ],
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
    expect(el.textContent).toContain("4 relaciones");
    expect(el.textContent).toContain("Capturan a cabecilla");
    expect(el.textContent).not.toContain("organization");
    await vi.waitFor(() => expect(el.textContent).toContain("Fuente: SIDPOL"));
    expect(el.textContent).toContain("Total: 9.");

    button(el, "Abrir en la red")!.click();
    expect(go).toHaveBeenLastCalledWith("red", "crimen-organizado");
    button(el, "Ver en el mapa")!.click();
    expect(go).toHaveBeenLastCalledWith("mapa", "Extorsión");
    button(el, "Revisar")!.click();
    expect(go).toHaveBeenLastCalledWith("revision");
    root.unmount();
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
            },
          ],
        },
      ],
      [
        /\/api\/v1\/views\/crimen-organizado\/crimen$/,
        {
          figures: { stories: 120, pending: 7, nodes: 40, edges: 15 },
          storiesByWeek: [],
          factsByType: [{ type: "extorsion", count: 3 }],
          actors: [
            { id: 1, name: "Clan Norte", type: "organization", degree: 4 },
          ],
          recent: [
            {
              id: 9,
              ref: "https://diario.pe/nota",
              outlet: "Diario",
              published: "2026-11-20",
              title: "Capturan a cabecilla",
            },
          ],
        },
      ],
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

    button(el, "Imprimir informe")!.click();
    expect(print).toHaveBeenCalledOnce();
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
