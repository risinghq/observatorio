import type { Database } from "bun:sqlite";
import { expect, test } from "bun:test";

import { ensureLocalAdmin } from "../src/auth.ts";
import { buildActs } from "../src/news/acts.ts";
import { createIncidentTables, type Incident } from "../src/news/incidents.ts";
import { Places } from "../src/news/places.ts";
import { NewsStore } from "../src/news/store.ts";
import { createApp, sqliteDb, testConfig } from "./helpers.ts";

const district = (ubigeo: string, nombre: string, provincia: string) => ({
  ubigeo,
  nombre,
  provincia,
  departamento: "La Libertad",
});
const PLACES = new Places([
  district("130101", "Trujillo", "Trujillo"),
  district("130102", "El Porvenir", "Trujillo"),
  district("131201", "Viru", "Viru"),
]);

const base: Incident = {
  crime: "homicidio",
  outcome: "ataque",
  date: null,
  department: "La Libertad",
  province: "Trujillo",
  district: null,
  summary: "",
  method: null,
  weapon: null,
  groups: [],
};

/** Stories by id: the day each came out and the incident it tells. */
const STORIES: [string, Partial<Incident>][] = [
  [
    "2026-03-03",
    {
      date: "2026-03-02",
      district: "El Porvenir",
      summary:
        "Un ataque armado contra una vivienda de Río Seco dejó cuatro muertos y un herido.",
      groups: [{ name: "Los Ejemplos del Norte", role: "mencionado" }],
    },
  ],
  [
    "2026-03-05",
    {
      outcome: "captura",
      crime: "sicariato",
      district: "El Porvenir",
      weapon: "pistola",
      summary:
        "Capturan a dos presuntos autores del ataque armado que dejó cuatro muertos en Río Seco.",
      groups: [{ name: "«Los Ejemplos» del Norte", role: "presunto_autor" }],
    },
  ],
  [
    "2026-03-04",
    {
      crime: "extorsion",
      province: "Virú",
      district: "Virú",
      summary: "Exigieron cupos a una empresa de transportes con una granada.",
      groups: [{ name: "Ejemplos Norte II", role: "presunto_autor" }],
    },
  ],
  [
    "2026-05-20",
    {
      district: "El Porvenir",
      summary:
        "Un ataque armado contra una vivienda de Río Seco dejó cuatro muertos y un herido.",
    },
  ],
];

async function site() {
  const { db: news } = new NewsStore(":memory:", "2026-01-01");
  createIncidentTables(news);
  STORIES.forEach(([published, told], at) =>
    addStory(news, at + 1, published, told),
  );
  buildActs(news, PLACES);
  const db = await sqliteDb();
  const config = testConfig();
  await ensureLocalAdmin(db, config);
  const app = createApp(db, config, undefined, news);
  const get = async (path: string) =>
    (await app.request(`/api/v1${path}`)).json() as Promise<any>;
  return { news, app, get };
}

function addStory(
  news: Database,
  id: number,
  published: string,
  told: Partial<Incident>,
) {
  const i = { ...base, ...told };
  news
    .query(
      "INSERT INTO articles (id, url, outlet, title, published) VALUES (?, ?, 'Diario', ?, ?)",
    )
    .run(id, `https://diario.test/${id}`, `Nota ${id}`, published);
  news
    .query("UPDATE articles SET text = ?, status = 'stored' WHERE id = ?")
    .run(i.summary, id);
  news
    .query("INSERT INTO incidents VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(
      id,
      id,
      i.crime,
      i.outcome,
      i.date,
      i.department,
      i.province,
      i.district,
      i.summary,
      i.method,
      i.weapon,
    );
  for (const g of i.groups)
    news
      .query("INSERT INTO incident_groups VALUES (?, ?, ?)")
      .run(id, g.name, g.role);
}

test("stories about one act become one act, and a later look-alike stays apart", async () => {
  const { get } = await site();
  const { acts } = await get("/acts");
  expect(
    acts.map((a: any) => [a.id, a.date, a.dated, a.ubigeo, a.stories]),
  ).toEqual([
    [4, "2026-05-20", 0, "130102", 1],
    [3, "2026-03-04", 0, "131201", 1],
    [1, "2026-03-02", 1, "130102", 2],
  ]);
  const { act, sources } = await get("/acts/2");
  expect(act).toMatchObject({ id: 1, outcome: "captura", weapon: "pistola" });
  expect(act.groups).toEqual([
    {
      id: expect.any(Number),
      name: expect.any(String),
      role: "presunto_autor",
    },
  ]);
  expect(sources.map((s: any) => s.url)).toEqual([
    "https://diario.test/1",
    "https://diario.test/2",
  ]);
});

test("the filters narrow the list and its summary alike", async () => {
  const { get } = await site();
  for (const [query, ids] of [
    ["place=1301", [4, 1]],
    ["place=1312&crime=extorsion", [3]],
    ["from=2026-03-03&to=2026-03-31", [3]],
    ["group=any", [3, 1]],
    ["q=rio seco viv", [4, 1]],
    ["crime=robo", []],
  ] as const) {
    const list = await get(`/acts?${query}`);
    expect([query, list.acts.map((a: any) => a.id)]).toEqual([query, [...ids]]);
    expect((await get(`/acts/summary?${query}`)).total).toBe(ids.length);
  }
  const { places } = await get("/places");
  expect(places).toContainEqual({ ubigeo: "1312", name: "Virú" });
});

test("an analyst joins two groups, and the join outlives a rebuild", async () => {
  const { news, app, get } = await site();
  const { groups } = await get("/groups");
  // "II" tells a splinter apart; quotes and articles do not.
  expect(groups.map((g: any) => [g.name, g.acts])).toEqual([
    ["Ejemplos Norte II", 1],
    ["Los Ejemplos del Norte", 1],
  ]);
  const [splinter, main] = groups;
  const join = (id: number, to: number) =>
    app.request(`/api/v1/groups/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ joined_to: to }),
    });
  expect((await join(main.id, main.id)).status).toBe(422);
  expect((await join(splinter.id, main.id)).status).toBe(200);
  for (const rebuilt of [false, true]) {
    if (rebuilt) buildActs(news, PLACES);
    const profile = await get(`/groups/${splinter.id}`);
    expect(profile.group.id).toBe(main.id);
    expect(profile.spellings).toEqual(["Ejemplos Norte II"]);
    expect(profile.acts.map((a: any) => a.id)).toEqual([3, 1]);
  }
});

test("the search finds a story by its text and opens it whole", async () => {
  const { get } = await site();
  const found = await get("/stories?q=granada");
  expect(found.total).toBe(1);
  expect(found.stories[0].snippet).toContain("\u0002granada\u0003");
  const { story, acts } = await get(`/stories/${found.stories[0].id}`);
  expect(story.text).toBe(STORIES[2]![1].summary);
  expect(acts.map((a: any) => a.id)).toEqual([3]);
  expect((await get('/stories?q="*')).total).toBe(0);
});
