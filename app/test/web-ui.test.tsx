import { beforeAll, describe, expect, mock, test } from "bun:test";
import { act } from "react";
import { createRoot } from "react-dom/client";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const anyProxy: unknown = new Proxy(() => anyProxy, {
  get: () => anyProxy,
  apply: () => anyProxy,
});

const sigmaCalls = {
  ctor: 0,
  refresh: 0,
  handlers: new Map<string, (e: Record<string, unknown>) => void>(),
};

mock.module("sigma", () => ({
  default: class {
    constructor() {
      sigmaCalls.ctor++;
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
let routes: [RegExp, unknown][] = [];

function installFetch(r: [RegExp, unknown][]) {
  routes = r;
  captured = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    captured.push({
      url,
      body: typeof init?.body === "string" ? init.body : undefined,
      contentType: (init?.headers as Record<string, string>)?.["content-type"],
    });
    const hit = routes.find(([re]) => re.test(url));
    const data = hit?.[1] ?? {};
    return {
      ok: true,
      json: async () => data,
    } as Response;
  }) as typeof fetch;
}

async function until(fn: () => boolean): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("condition never became true");
}

function render() {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  return { el, root };
}

function click(el: HTMLElement) {
  el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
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
  beforeAll(() => {
    (
      HTMLCanvasElement.prototype as unknown as Record<string, unknown>
    ).getContext = () => anyProxy;
  });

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
    ]);
    const { App } = await import("../web/src/App.tsx");
    const { Gate } = await import("../web/src/auth/Gate.tsx");
    const { el, root } = render();
    await act(async () => {
      root.render(
        <Gate>
          {(session, logout) => <App session={session} logout={logout} />}
        </Gate>,
      );
    });
    await until(() =>
      [...el.querySelectorAll("button")].some((b) => b.textContent === "Red"),
    );
    const navBtn = [...el.querySelectorAll("button")].find(
      (b) => b.textContent === "Red",
    )!;
    await act(async () => {
      click(navBtn);
    });
    await until(
      () => el.textContent?.includes("Recalcular disposición") === true,
    );
    expect(el.textContent).toContain("Recalcular disposición");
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
    const { RevisionPage } = await import("../web/src/pages/Revision.tsx");
    const me = { email: "a@b.c", role: "analyst" };
    const { el, root } = render();
    await act(async () => {
      root.render(<RevisionPage me={me} />);
    });

    const tab = [...el.querySelectorAll("button")].find(
      (b) => b.textContent === "Documentos",
    );
    expect(tab).toBeTruthy();
    await act(async () => {
      click(tab!);
    });

    await until(() => el.querySelector('input[type="file"]') !== null);
    const input = el.querySelector('input[type="file"]')!;
    const csv = "titulo,texto,fecha,fuente\nTítulo,Texto,2025-01-01,Fuente\n";
    const file = new File([csv], "datos.csv", { type: "text/csv" });
    Object.defineProperty(input, "files", {
      value: [file],
      configurable: true,
    });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 0));
    });

    await until(
      () =>
        captured.find((r) => r.url.includes("documents/closed")) !== undefined,
    );
    const post = captured.find((r) => r.url.includes("documents/closed"))!;
    expect(post.body).toBe(csv);
    expect(post.contentType).toBe("text/csv");
    await until(() => el.textContent?.includes("1 nuevos") === true);
    root.unmount();
  });

  test("focus changes refresh sigma instead of rebuilding it", async () => {
    sigmaCalls.ctor = 0;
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
            domain: "crimen-organizado",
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
    const { RedPage } = await import("../web/src/pages/Red.tsx");
    const { el, root } = render();
    await act(async () => {
      root.render(<RedPage me={null} />);
    });
    await until(() => captured.some((r) => r.url.includes("/api/v1/graph")));
    await new Promise((r) => setTimeout(r, 50));
    const built = sigmaCalls.ctor;
    const refreshes = sigmaCalls.refresh;

    await act(async () => {
      sigmaCalls.handlers.get("clickNode")?.({ node: "1" });
    });
    await until(() => sigmaCalls.refresh > refreshes);
    expect(sigmaCalls.ctor).toBe(built);

    await until(
      () =>
        captured.find((r) => r.url.includes("/api/v1/nodes/1")) !== undefined,
    );
    expect(el.querySelector("canvas")).not.toBeNull();
    root.unmount();
  });
});
