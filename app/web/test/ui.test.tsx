import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page } from "vitest/browser";

import { followedQuery } from "../../src/desk.ts";
import type {
  Act,
  ActDetail,
  Group,
  GroupInfo,
  GroupTrends,
  Summary,
  Victim,
} from "../src/api.ts";
import { App } from "../src/App.tsx";
import { rememberArea } from "../src/area.ts";
import type { Role } from "../src/auth/session.ts";
import { formatDay } from "../src/format.ts";
import { dayAgo } from "../src/period.ts";
import "../src/styles.css";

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
  moved: null,
  groups: [{ id: 1, name: "Los Pulpos", role: "autor", backing: "uno" }],
};
/** A crime from 2024 with its arrest and its sentence. */
const CASE: Act = {
  ...ACT,
  id: 6,
  crime: "homicidio",
  outcome: "condena",
  date: "2024-05-01",
  dated: 2,
  summary: "Mataron a un comerciante.",
  moved: "2026-12-10",
};

/** Of a case whose stories give no detail of the attack. */
const UNTOLD: ActDetail = {
  amount: null,
  currency: null,
  period: null,
  attackers: null,
  vehicle: null,
  motive: null,
  hour: null,
  shift: null,
  setting: null,
  threats: [],
  victims: [],
  companies: [],
};
const ATTACK: ActDetail = {
  ...UNTOLD,
  amount: 50,
  currency: "soles",
  period: "diario",
  victims: [{ harm: "herido", sex: "hombre", age: 40, trade: "chofer" }],
};

const ALIKE: Act = { ...ACT, id: 12, summary: "Balean un bus." };

const group = (id: number, name: string): Group => ({
  id,
  name,
  acts: 10 - id,
  mentions: 1,
  last: "2026-11-20",
  crime: "extorsion",
  place: "1301",
});
const GROUPS = [group(1, "Los Pulpos"), group(2, "La Nueva Jauría")];

const INFO: GroupInfo = {
  group: { id: 1, name: "Los Pulpos", hidden: 0 },
  spellings: [{ id: 3, name: "Pulpos de Trujillo" }],
  similar: [2],
  members: [{ id: 5, name: "Los Pulpos de Moche", acts: 4 }],
  heads: [],
};
const TREND: Pick<
  GroupTrends["fresh"][number],
  "crimes" | "places" | "backing" | "first" | "last" | "sources"
> = {
  crimes: [["extorsion", 3]],
  places: [["1301", 4]],
  backing: { oficial: 1, varios: 1, uno: 2 },
  first: "2026-10-05",
  last: "2026-12-01",
  sources: [],
};
const TRENDS: GroupTrends = {
  now: { from: "2026-09-23", to: "2026-12-21" },
  before: { from: "2026-06-25", to: "2026-09-22" },
  fresh: [
    {
      ...TREND,
      id: 5,
      name: "Los Pulpos de Moche",
      acts: 4,
      from: [{ id: 1, name: "Los Pulpos" }],
    },
  ],
  active: [
    {
      ...TREND,
      id: 1,
      name: "Los Pulpos",
      now: 12,
      before: 6,
      family: { now: 30, before: 8 },
    },
    {
      ...TREND,
      id: 2,
      name: "La Nueva Jauría",
      now: 20,
      before: 5,
      family: null,
    },
  ],
  uneven: ["Diario Nuevo"],
};

const SUMMARY: Summary = {
  total: 1,
  all: 41,
  around: 1,
  moved: 1,
  places: [["130102", 1]],
  months: [["2026-11", 1]],
  crimes: [["extorsion", 1]],
  targets: [["transporte", 1]],
  states: [["captura", 1]],
  arms: [["fuego", 1]],
  groups: GROUPS,
  relations: [
    { kind: "rival", id: 2, name: "La Nueva Jauría", acts: 3 },
    { kind: "junto", id: 2, name: "La Nueva Jauría", acts: 1 },
  ],
  backing: [["uno", 4]],
  before: null,
};
/** Homicides rose beyond chance and extortion did not. */
const RISE: Summary = {
  ...SUMMARY,
  total: 80,
  crimes: [
    ["homicidio", 44],
    ["extorsion", 36],
  ],
  before: {
    from: "2026-10-02",
    to: "2026-10-31",
    total: 50,
    places: [["130102", 1]],
    crimes: [
      ["extorsion", 30],
      ["homicidio", 20],
    ],
    groups: [],
    read: [1000, 950],
    compared: [98, 95],
  },
};

const SOURCE = {
  id: 8,
  url: "https://diario.example/nota",
  outlet: "Diario",
  title: "Caen dos por cupos",
  published: "2026-11-20",
};
const OPENED = { how: "nuevo", why: null, sure: true };

const SINCE = "2026-12-20T15:00:00.000Z";
const UNTIL = "2026-12-21T20:00:00.000Z";
const STEP = {
  id: 7,
  outcome: "condena",
  date: "2026-12-10",
  dated: 1,
  summary: "Le dieron 35 años.",
};
const VICTIM: Victim = {
  act: 5,
  crime: "extorsion",
  outcome: "ataque",
  date: "2026-12-12",
  ubigeo: "130102",
  target: "transporte",
  company: "Línea 1",
  amount: 5000,
  currency: "dolares",
  period: null,
  threats: ["nota"],
  groups: [{ id: 1, name: "Los Pulpos", backing: "uno" }],
  earlier: 2,
  signs: ["antes", "nota"],
  care: { state: "ahora", from: "2026-12-17", to: "2026-12-26" },
};
/** A new case and a known one that moved, all under the first search. */
const news = (follows: string[]) => ({
  since: SINCE,
  until: UNTIL,
  searches: [...follows, ""].map((query, i) =>
    i
      ? { query, total: 0, cases: [] }
      : {
          query,
          total: 2,
          cases: [
            { act: CASE, steps: [STEP], old: true },
            { act: ACT, steps: [], old: false },
          ],
        },
  ),
});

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
    /^\/series\/sidpol\.json$/,
    {
      built: "2026-12-01",
      months: [2024, 2025].flatMap((year) =>
        Array.from(
          { length: 12 },
          (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`,
        ),
      ),
      modalities: [{ name: "Extorsión", file: "extorsion.json", total: 400 }],
    },
  ],
  [
    /^\/series\/extorsion\.json$/,
    {
      rows: {
        "130102": [...Array(12).fill(10), ...Array(12).fill(15)],
        "130201": [...Array(21).fill(10), 40, 40, 40],
        "150101": Array(24).fill(99),
      },
    },
  ],
  [
    /^\/follow-up/,
    {
      today: "2026-12-21",
      from: "2026-11-22",
      victims: [
        VICTIM,
        {
          ...VICTIM,
          act: 12,
          target: "comercio",
          company: null,
          signs: [],
          care: { state: "pronto", from: "2026-12-23", to: "2027-01-01" },
        },
      ],
    },
  ],
  [
    /^\/companies\/districts$/,
    { since: "2025-01-01", districts: ["150135", "070106"] },
  ],
  [
    /^\/series\/homicides\.json$/,
    {
      built: "2026-12-24",
      ceic: {
        years: [2023, 2024],
        rows: {
          "1301": [90, 100],
          "1306": [0, 5],
          "1312": [9, 40],
          "1501": [900, 1000],
        },
      },
      sinadef: {
        years: [2024, 2025],
        rows: { "13": [110, 120], "15": [500, 600] },
        through: "2026-11-30",
      },
    },
  ],
  [
    /^\/acts\/deaths\?year=2025$/,
    {
      deaths: [
        ["", 7],
        ["13", 2],
        ["1301", 96],
        ["1312", 10],
        ["1501", 600],
      ],
    },
  ],
  [/^\/groups$/, { groups: GROUPS }],
  [/^\/groups\/\d$/, INFO],
  [/^\/groups\/trends/, TRENDS],
  [
    /^\/acts\/next/,
    {
      places: [
        {
          ubigeo: "130102",
          acts: 12,
          recent: 5,
          last: "2026-11-20",
          crime: { name: "extorsion", acts: 12 },
          group: null,
          shift: null,
          trade: null,
        },
      ],
      areas: [["130102", 12]],
      unplaced: 3,
      districts: 11,
      check: { found: 20, acts: 50, named: 3 },
    },
  ],
  [/^\/acts\/summary\?from=2026-11-01/, RISE],
  [
    /^\/acts\/summary\?from=2026-10-01/,
    { ...RISE, before: { ...RISE.before, read: [1000, 300] } },
  ],
  [
    /^\/acts\/summary\?from=2026-09-01/,
    { ...RISE, before: { ...RISE.before, compared: [85, 22] } },
  ],
  [
    /^\/acts\/summary\?from=2026-08-01/,
    { ...RISE, total: 11, before: { ...RISE.before, total: 4 } },
  ],
  [/^\/acts\/summary\?group=1&accused=1$/, { ...SUMMARY, total: 9 }],
  [/^\/acts\/summary\?group=1$/, { ...SUMMARY, total: 10 }],
  [/^\/acts\/summary/, SUMMARY],
  [
    /^\/acts\/5$/,
    {
      act: ACT,
      detail: ATTACK,
      steps: [{ ...ACT, id: 5 }],
      sources: [
        {
          ...SOURCE,
          ...OPENED,
          incident: 5,
          step: 5,
          quotes: ["Serían de la banda «Los Pulpos»."],
        },
      ],
      separated: [],
    },
  ],
  [/^\/acts\/\d+\/similar$/, { similar: [{ act: ALIKE, shared: ["grupo"] }] }],
  [
    /^\/acts\/6$/,
    {
      act: CASE,
      detail: UNTOLD,
      steps: [
        { ...CASE, outcome: "ataque" },
        {
          ...CASE,
          id: 7,
          outcome: "condena",
          date: "2026-12-10",
          dated: 1,
          summary: "Le dieron 35 años.",
          stories: 1,
        },
      ],
      sources: [
        { ...SOURCE, ...OPENED, incident: 6, step: 6, quotes: [] },
        {
          ...SOURCE,
          id: 9,
          incident: 7,
          title: "Condenan al autor",
          step: 7,
          quotes: [],
          how: "modelo",
          why: "Mismo detenido.",
          sure: false,
        },
      ],
      separated: [ALIKE],
    },
  ],
  [/^\/acts\/brief/, { acts: [{ ...ACT, sources: [SOURCE] }] }],
  [/^\/acts\?.*moved=1/, { acts: [CASE], page: 50 }],
  [/^\/acts/, { acts: [ACT], page: 50 }],
  [
    /^\/stories\?/,
    {
      total: 1,
      stories: [
        { ...SOURCE, snippet: "cobraban \u0002cupos\u0003 a choferes" },
      ],
    },
  ],
];

/** The server's part in what the user keeps. */
function answerDesk(path: string, body: unknown) {
  if (path.startsWith("/desk/new")) return news(desk.follows);
  const { query = {}, picks } = (body ?? {}) as {
    query?: Record<string, string>;
    picks?: number[];
  };
  const asked = followedQuery(query);
  if (path === "/desk/follow") desk.follows.push(asked);
  if (path === "/desk/unfollow")
    desk.follows = desk.follows.filter((f) => f !== asked);
  if (picks) desk.picks = picks;
  return desk;
}

let desk: { follows: string[]; picks: number[] };
let requests: Req[];
let root: Root;
let el: HTMLElement;

beforeEach(async () => {
  await page.viewport(1440, 900);
  requests = [];
  desk = { follows: [], picks: [] };
  rememberArea("");
  vi.stubGlobal("scrollTo", () => {});
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = url.replace("/api/v1", "");
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body as string) : undefined;
    requests.push({ method, url: path, body });
    if (path.startsWith("/desk")) return Response.json(answerDesk(path, body));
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

const button = (name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });
const heading = (name: string) =>
  page.getByRole("heading", { level: 1, name, exact: true });
const shows = (locator: ReturnType<typeof button>) =>
  expect.element(locator).toBeVisible();
const search = (text: string) => page.getByRole("combobox").fill(text);
const enter = () =>
  el.querySelector<HTMLFormElement>("search form")!.requestSubmit();
const until = (check: () => void) => vi.waitFor(check);
const query = () => Object.fromEntries(new URLSearchParams(location.search));

describe("web ui", () => {
  test("a role sees the pages and actions it can use", async () => {
    // A link to a page beyond the role lands on the main screen.
    open("/usuarios");
    await shows(heading("1 víctima necesita cuidado hoy"));
    await button("Menú").click();
    await shows(page.getByRole("link", { name: "Denuncias oficiales" }));
    expect(el.textContent).not.toContain("Usuarios");
    await page.getByRole("link", { name: "Casos", exact: true }).click();
    await shows(page.getByText(/21 dic.* 2026\. Faltan analizar 1,200/));

    await button("Más filtros").click();
    await button(/^Los Pulpos/).click();
    await shows(heading("10 casos en que aparece Los Pulpos"));
    expect(query()).toEqual({ group: "1" });
    await page
      .getByRole("link", { name: "Ver la página de Los Pulpos" })
      .click();
    await shows(page.getByText("También escrito: Pulpos de Trujillo."));
    expect(el.textContent).not.toContain("Corregir");
  });

  test("the cases a group is accused of are a filter that can be taken out", async () => {
    open("/casos?group=1");
    await button("Ver solo donde lo acusan").click();
    await shows(heading("9 casos en que la prensa acusa a Los Pulpos"));
    expect(query()).toEqual({ group: "1", accused: "1" });
    expect(requests.map((r) => r.url)).toContain(
      "/acts?group=1&accused=1&page=0",
    );

    await button("Quitar Solo donde lo acusan").click();
    await shows(heading("10 casos en que aparece Los Pulpos"));
    expect(query()).toEqual({ group: "1" });
  });

  test("the first screen tells what is new, until it is marked as seen", async () => {
    desk.follows = ["place=1301&crime=extorsion", "group=2"];
    open("/");
    await shows(
      page.getByText(/^2 casos con novedades desde el 20 dic.*10:00/),
    );
    await shows(
      page.getByRole("link", { name: "Extorsión, Trujillo, La Libertad" }),
    );
    await shows(page.getByRole("heading", { name: "Lo demás en Perú" }));
    // The known case says what it did, not only what it is.
    await shows(page.getByText("Casos conocidos que avanzaron"));
    await shows(page.getByText(/^Condena, 10 dic.*Le dieron 35 años\.$/));

    const unfollow = button("Dejar de seguir La Nueva Jauría");
    await unfollow.click();
    await expect.element(unfollow).not.toBeInTheDocument();

    const seen = () =>
      requests.filter((r) => r.url === "/desk/seen").map((r) => r.body);
    await button("Marcar todo como visto").click();
    await button("Deshacer").click();
    await until(() =>
      expect(seen()).toEqual([{ until: UNTIL }, { until: SINCE }]),
    );
  });

  test("a search is followed without its period", async () => {
    open("/?place=1301&days=30");
    await button("Seguir").click();
    await shows(button("Dejar de seguir"));
    await page.getByRole("link", { name: "Observatorio" }).click();
    await page.getByRole("link", { name: "Trujillo, La Libertad" }).click();
    await shows(button("Dejar de seguir"));
    expect(query()).toEqual({ place: "1301" });
  });

  test("a brief is made of the cases the user chose", async () => {
    open("/");
    await button(`Informe: ${CASE.summary}`).click();
    await button(`Informe: ${ACT.summary}`).click();
    expect(desk.picks).toEqual([6, 5]);
    await button("Informe (2)").click();
    await page
      .getByRole("link", { name: "Informe con los 2 casos elegidos" })
      .click();
    await shows(heading("1 caso elegido"));
    expect(query()).toEqual({ hechos: "6,5" });
    expect(requests.some((r) => r.url.startsWith("/acts/summary"))).toBe(false);
    // The only case the server tells is the last one to take out.
    await button(`Quitar del informe: ${ACT.summary}`).click();
    await shows(heading("1 víctima necesita cuidado hoy"));
    await shows(button("Informe (1)"));
  });

  test("the coverage names the places the news tells little of first", async () => {
    const rows = () =>
      [...el.querySelectorAll("tbody tr")].map((row) =>
        [...row.children].map((cell) => cell.textContent),
      );
    open("/cobertura");
    await until(() =>
      expect(rows()).toEqual([
        ["15", "60", "600", "1,000", "600"],
        ["La Libertad", "74", "108", "145", "120"],
      ]),
    );
    await shows(page.getByText(/^7 muertes de las noticias sin contar/));

    // The death records say no province, and five homicides give no share.
    await page.getByRole("link", { name: "La Libertad" }).click();
    await shows(heading("Cuánto cubre la prensa: La Libertad"));
    expect(rows()).toEqual([
      ["1312", "25", "10", "40"],
      ["Trujillo", "96", "96", "100"],
      ["1306", "pocos", "0", "5"],
    ]);
    await page.getByRole("link", { name: "Trujillo" }).click();
    expect(query()).toEqual({ place: "1301" });
  });

  test("the groups page says a group rises only beyond chance, and opens its page", async () => {
    open("/grupos?place=1301");
    await shows(heading("1 nombre nuevo y 1 grupo que sube"));
    const groupsUnder = (title: string) =>
      [...el.querySelectorAll("section")]
        .filter((part) =>
          part.querySelector("h2")?.textContent?.startsWith(title),
        )
        .flatMap((part) => [...part.querySelectorAll("li a")])
        .map((link) => link.textContent);
    expect(groupsUnder("Suben")).toEqual(["La Nueva Jauría"]);
    expect(groupsUnder("Nombres nuevos")).toContain("Los Pulpos de Moche");
    expect(groupsUnder("Ya conocidos")).toEqual(["Los Pulpos"]);

    await page.getByRole("link", { name: "Los Pulpos", exact: true }).click();
    await shows(heading("Los Pulpos"));
    expect(location.pathname).toBe("/grupos/1");
  });

  test("a group's page keeps its rivals apart from those accused with it", async () => {
    open("/grupos/1");
    await shows(page.getByText(/no prueba que sea responsable/));
    const casesWith = (title: string) =>
      [...el.querySelectorAll("section section")]
        .find((part) => part.querySelector("h3")?.textContent === title)
        ?.querySelector("li a:last-child")
        ?.getAttribute("href");
    expect(casesWith("Enfrentados")).toBe("/casos?group=1&with=rival-2");
    expect(casesWith("Acusados del mismo caso")).toBe(
      "/casos?group=1&with=junto-2",
    );
    // The newest case has its source beside it.
    await shows(page.getByRole("link", { name: /^Diario, 20 nov/ }).first());
  });

  test("a group that does not exist says so and leads to the others", async () => {
    open("/grupos/999999");
    await shows(page.getByRole("alert"));
    await page
      .getByRole("link", { name: "Ver los grupos en las noticias" })
      .click();
    await shows(heading("1 nombre nuevo y 1 grupo que sube"));
  });

  test("common crimes stay out until they are asked for", async () => {
    open("/explorar");
    await shows(heading("1 caso de crimen organizado"));
    await button("Incluir 40 de delitos comunes").click();
    await shows(heading("1 caso"));
    await button("Ver solo crimen organizado").click();
    await until(() => expect(query()).toEqual({}));
  });

  test("the police figures say how much, when they count the same", async () => {
    open("/?place=13&crime=extorsion");
    // Its two districts, in the last 3 months and in the 3 before: 45 and 120
    // against 45 and 30.
    await shows(page.getByText("165", { exact: true }));
    await shows(page.getByText("120% más"));
    await button(/^Transporte/).click();
    await expect
      .element(page.getByText("Cuánto se denuncia"))
      .not.toBeInTheDocument();
  });

  test("the box finds a group, a crime in a place, or the words", async () => {
    open("/?days=30");
    await search("jauria");
    await shows(page.getByRole("option", { name: /La Nueva Jauría/ }));
    enter();
    // The period in force stays.
    await until(() => expect(query()).toEqual({ days: "30", group: "2" }));

    await search("extorsion en trujillo");
    enter();
    await until(() =>
      expect(query()).toEqual({
        days: "30",
        group: "2",
        crime: "extorsion",
        place: "1301",
      }),
    );
    await search("pulpos secuestro contra el comercio en la libertad");
    enter();
    await until(() =>
      expect(query()).toEqual({
        days: "30",
        group: "1",
        crime: "secuestro",
        target: "comercio",
        place: "13",
      }),
    );

    // A word for those attacked is their filter.
    await search("colegio");
    enter();
    await until(() => expect(query().target).toBe("educacion"));

    await search("cupos");
    enter();
    await until(() =>
      expect(query()).toEqual({
        days: "30",
        group: "1",
        crime: "secuestro",
        target: "educacion",
        place: "13",
        q: "cupos",
        ver: "noticias",
      }),
    );
    await shows(page.getByRole("link", { name: "Caen dos por cupos" }));
    expect(el.querySelector("mark")!.textContent).toBe("cupos");
  });

  test("each count is a filter, and its press or its chip lets it go", async () => {
    open("/?place=130102");
    await shows(
      heading(
        "1 caso de crimen organizado en El Porvenir, Trujillo, La Libertad",
      ),
    );
    await button("Más filtros").click();
    await button(/^Transporte/).click();
    await until(() =>
      expect(query()).toEqual({ place: "130102", target: "transporte" }),
    );
    await button(/^Transporte/).click();
    await until(() => expect(query()).toEqual({ place: "130102" }));

    const month = button("nov 2026: 1 caso");
    await month.click();
    await until(() =>
      expect(query()).toEqual({
        place: "130102",
        from: "2026-11-01",
        to: "2026-11-30",
      }),
    );
    await expect.element(month).toHaveAttribute("aria-pressed", "true");
    await month.click();
    await until(() => expect(query()).toEqual({ place: "130102" }));

    // Letting a district go leaves its province in view.
    await button(/^El Porvenir/).click();
    await until(() => expect(query()).toEqual({ place: "1301" }));
    await button("Quitar Trujillo, La Libertad").click();
    await until(() => expect(query()).toEqual({}));
    // The chip is gone, so the title it changed takes the focus.
    await expect.element(heading("1 caso de crimen organizado")).toHaveFocus();
  });

  test("a group shows its rivals and who accuses it, until it goes", async () => {
    open("/?group=1");
    await button("Más filtros").click();
    await button(/^La Nueva Jauría ?3/).click();
    await shows(button("Quitar Rival de La Nueva Jauría"));
    await button(/^Un solo medio/).click();
    await until(() =>
      expect(query()).toEqual({ group: "1", with: "rival-2", backing: "uno" }),
    );
    await button("Quitar Los Pulpos").click();
    await until(() => expect(query()).toEqual({}));
  });

  test("a period says what changed, and each change is a filter", async () => {
    open("/?from=2026-11-01&to=2026-11-30");
    const change = page.getByText("Homicidio subió de 20 a 44");
    await shows(change);
    await expect
      .element(page.getByText(/Extorsión (subió|bajó)/))
      .not.toBeInTheDocument();
    await expect.element(page.getByText(/casualidad/)).not.toBeInTheDocument();
    await change.getByRole("button").click();
    await until(() => expect(query().crime).toBe("homicidio"));
  });

  test("a total that chance can move is said to be so", async () => {
    open("/?from=2026-08-01&to=2026-08-31");
    await shows(page.getByText(/11 casos, antes 4 .*puede ser casualidad/));
  });

  test("a brief tells the period with its sources and is copied clean", async () => {
    const write = vi.fn(async (_items: ClipboardItem[]) => {});
    vi.stubGlobal("navigator", { clipboard: { write } });
    open("/?from=2026-11-01&to=2026-11-30");
    await button("Descargar").click();
    await page.getByRole("link", { name: /^Informe breve/ }).click();
    await shows(page.getByText("Homicidio subió de 20 a 44."));
    await shows(page.getByText("noviembre de 2026"));
    await button("Copiar").click();
    await shows(page.getByText("Copiado"));
    const [item] = write.mock.calls[0]![0];
    for (const type of ["text/html", "text/plain"]) {
      const text = await (await item!.getType(type)).text();
      expect(text).toContain(ACT.summary);
      expect(text).toContain(SOURCE.outlet);
      expect(text).not.toContain("Quitar");
    }
    await button(`Quitar del informe: ${ACT.summary}`).click();
    await until(() => expect(query().sin).toBe(String(ACT.id)));
  });

  test("a brief of the last days says which days they are", async () => {
    open("/informe?days=30");
    const days = `${formatDay(dayAgo(30))} al ${formatDay(dayAgo(0))}`;
    await shows(page.getByText(days, { exact: true }));
  });

  test("no change is told when the days before were hardly read", async () => {
    open("/?from=2026-10-01&to=2026-10-31");
    await shows(page.getByText(/Todavía no se puede comparar/));
    await expect
      .element(page.getByText("Homicidio subió de 20 a 44"))
      .not.toBeInTheDocument();
  });

  test("no change is told while one period may still hold repeats", async () => {
    open("/?from=2026-09-01&to=2026-09-30");
    await shows(page.getByText(/varias noticias cuentan el mismo caso/));
    await expect
      .element(page.getByText("Homicidio subió de 20 a 44"))
      .not.toBeInTheDocument();
  });

  test("an act opens in place with its doubts and its sources", async () => {
    open("/?place=1301");
    await button(/^Extorsión, captura/).click();
    await shows(page.getByText("2 detenidos, 1 presunto cabecilla"));
    await shows(page.getByText("Mercado Modelo"));
    await shows(page.getByText("S/ 50 por día"));
    await shows(page.getByText("Fecha de publicación"));
    await page.getByText("Qué dicen las noticias (1)").click();
    await shows(page.getByText("Serían de la banda «Los Pulpos»."));
    await expect
      .element(page.getByRole("link", { name: "Ver en el medio" }))
      .toHaveAttribute("href", SOURCE.url);
    expect(query()).toEqual({ place: "1301" });
  });

  test("an older crime that moved opens as a timeline", async () => {
    open("/?from=2026-12-01&to=2026-12-31");
    await button(/^1 caso anterior con novedades/).click();
    await shows(heading("1 caso anterior de crimen organizado con novedades"));
    // Its row gives the day of the sentence, and then the crime's date.
    await shows(page.getByText(/^10 dic/));
    await shows(page.getByText("Ocurrió: mayo de 2024"));
    await button(/^Homicidio, condena/).click();
    await shows(page.getByText("Le dieron 35 años."));
    await shows(page.getByRole("link", { name: "Condenan al autor" }));
  });

  test("a phone opens the filters over the list and says what they leave", async () => {
    await page.viewport(390, 844);
    open("/explorar");
    await shows(button(/^Extorsión, captura/));
    await button("Filtros").click();
    await button(/^Los Pulpos/).click();
    await until(() => expect(query()).toEqual({ group: "1" }));

    await button("Ver 10 casos").click();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    await expect.element(button("Filtros")).toHaveFocus();
    await shows(button("Quitar Los Pulpos"));
  });

  test("a case tells the attack and how sure it is, and is followed", async () => {
    open("/hechos/5");
    await shows(heading("Extorsión en El Porvenir, Trujillo, La Libertad"));
    await shows(page.getByText("S/ 50 por día"));
    await shows(page.getByText(/^Hombre herido, .*, 40 años$/));
    await shows(page.getByText(/Conviene confirmarlo con otra fuente/));
    await shows(page.getByText("Autor según la nota. Fuente: un solo medio"));

    await button("Seguir").click();
    await shows(button("Dejar de seguir"));
    expect(desk.follows).toEqual(["hechos=5"]);
  });

  test("a place ranks its districts, and each opens its own page", async () => {
    open("/lugares?place=1301");
    await shows(heading("Trujillo, La Libertad"));
    await shows(page.getByText(/^5 en los últimos 30 días/));
    await page.getByText("Cómo se calcula").click();
    await shows(page.getByText(/acertó el distrito de 40 de cada 100 casos/));

    await page.getByRole("link", { name: "El Porvenir", exact: true }).click();
    expect(query()).toEqual({ place: "130102" });
    await shows(heading("El Porvenir, Trujillo, La Libertad"));
    // 15 reports in each of the last months on file.
    await shows(page.getByText("45", { exact: true }));
  });

  test("the police view of a place says which reports jumped", async () => {
    open("/lugares?place=13");
    await button("Denuncias de extorsión").click();
    expect(query()).toEqual({ place: "13", ver: "denuncias" });
    await shows(page.getByText("Suben más de lo normal"));
    await shows(page.getByText(/^En vez de \d+/));
    await shows(page.getByText("Con más denuncias"));
  });

  test("the first screen tells of its area only what is known there", async () => {
    open("/hoy?place=13");
    await shows(page.getByText(/^120 en vez de/));
    await shows(page.getByText("Línea 1"));
    // The list of districts to watch was measured in Lima and Callao.
    expect(el.textContent).not.toContain("Dónde vigilar el transporte");
  });

  test("a victim says until when it needs care, why, and where that comes from", async () => {
    open("/seguimiento");
    await shows(page.getByText("Quedan 5 días"));
    await shows(page.getByText("Ya la habían atacado"));
    await page.getByText("Línea 1", { exact: true }).click();
    await shows(
      page.getByText("Los Pulpos (un solo medio)", { exact: true }).first(),
    );
    await shows(page.getByRole("link", { name: "Ver el caso y sus noticias" }));
    await shows(page.getByText(/^US\$ 5,000/).first());

    await button("Comercio 1").click();
    await shows(page.getByText("Empieza en 2 días"));
    await expect
      .element(page.getByText("Quedan 5 días"))
      .not.toBeInTheDocument();
    expect(query()).toEqual({ tipo: "comercio" });
  });

  test("the area chosen once opens every section", async () => {
    open("/");
    await shows(page.getByText("Dónde vigilar el transporte"));
    await button("Lugar: Todo el Perú").click();
    await page
      .getByRole("searchbox", { name: /^Buscar un distrito/ })
      .fill("truj");
    await button("Trujillo, La Libertad").click();
    await page.getByRole("link", { name: "Seguimiento", exact: true }).click();
    expect(query()).toEqual({ place: "1301" });
    await until(() =>
      expect(requests.some((r) => r.url === "/follow-up?place=1301")).toBe(
        true,
      ),
    );
  });

  test("a reader sees the cases like one, and an analyst corrects it", async () => {
    open("/hechos/6");
    await shows(page.getByText("Balean un bus."));
    await shows(page.getByText(/mismo grupo/));
    await shows(page.getByText("Las noticias solo dicen el mes"));
    await shows(page.getByText("La IA unió 1 noticia sin estar segura"));
    expect(el.textContent).not.toMatch(/mismo caso|Volver a unir|No es de/);
  });

  test("an analyst takes a story out and joins a case", async () => {
    open("/hechos/6", "analyst");
    await shows(page.getByText("Unida por IA, con dudas: Mismo detenido."));
    await button("No es de este caso: Condenan al autor").click();
    await button("Volver a unir").click();
    await button("Es el mismo caso").click();
    await shows(page.getByText(/ya son uno/));
    expect(requests.filter((r) => r.method === "POST")).toEqual([
      { method: "POST", url: "/acts/6/take-out", body: { incidents: [7] } },
      { method: "POST", url: "/acts/6/join", body: { act: 12 } },
      { method: "POST", url: "/acts/6/join", body: { act: 12 } },
    ]);
  });

  test("an analyst separates, joins and hides a group", async () => {
    const patches = () => requests.filter((r) => r.method === "PATCH");
    open("/grupos/1", "analyst");
    await button("Corregir este grupo").click();
    await button("Separar Pulpos de Trujillo").click();
    await shows(page.getByText(/^Pulpos de Trujillo ya tiene/));
    await button("No es un grupo").click();
    await shows(page.getByText("Nombres parecidos"));
    await button(/^Unir con La Nueva Jauría/).click();
    await until(() =>
      expect(patches()).toEqual([
        { method: "PATCH", url: "/groups/3", body: { joined_to: null } },
        { method: "PATCH", url: "/groups/1", body: { hidden: true } },
        { method: "PATCH", url: "/groups/1", body: { joined_to: 2 } },
      ]),
    );
  });
});
