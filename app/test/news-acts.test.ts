import type { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { strFromU8, unzipSync } from "fflate";

import { createApp } from "../src/api.ts";
import { buildActs } from "../src/news/acts.ts";
import { dayAgo } from "../src/news/acts-query.ts";
import { OutOfQuota, type Incident } from "../src/news/incidents.ts";
import { Places } from "../src/news/places.ts";
import { CrimeMatcher, type Verdict } from "../src/news/same-crime.ts";
import { accountsDb, newsDb, pageStore, testConfig } from "./helpers.ts";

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
  evidence: null,
  happened: null,
  news: "nuevo",
  date: null,
  department: "La Libertad",
  province: "Trujillo",
  district: null,
  summary: "",
  method: null,
  weapon: null,
  target: null,
  spot: null,
  groups: [],
  people: {},
};

/** Stories by id: the day each came out and the incident it tells. */
const STORIES: [string, Partial<Incident>][] = [
  [
    "2026-03-03",
    {
      date: "2026-03-02",
      district: "El Porvenir",
      target: "particular",
      spot: "Asentamiento Río Seco",
      summary:
        "Un ataque armado contra una vivienda de Río Seco dejó cuatro muertos y un herido.",
      groups: [{ name: "Los Ejemplos del Norte", role: "mencionado" }],
      people: { muertos: 4, heridos: 1 },
    },
  ],
  [
    "2026-03-05",
    {
      outcome: "captura",
      crime: "sicariato",
      district: "El Porvenir",
      weapon: "pistola",
      target: "transporte",
      summary:
        "Capturan a dos presuntos autores del ataque armado que dejó cuatro muertos en Río Seco.",
      groups: [{ name: "«Los Ejemplos» del Norte", role: "presunto_autor" }],
      people: { muertos: 5, detenidos: 2 },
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

// The downloads open the files again in their own thread.
const dir = mkdtempSync(join(tmpdir(), "acts-"));
afterAll(() => rmSync(dir, { recursive: true }));
let sites = 0;

function site() {
  const at = join(dir, String(++sites));
  const news = newsDb(`${at}-news.db`);
  STORIES.forEach(([published, told], at) =>
    addStory(news, at + 1, published, told),
  );
  buildActs(news, PLACES);
  const pages = pageStore(`${at}-pages.db`);
  const app = createApp(accountsDb(), news, pages, testConfig());
  const get = async (path: string) =>
    (await app.request(`/api/v1${path}`)).json() as Promise<any>;
  return { news, pages, app, get };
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
    .run(
      [i.summary, ...i.groups.map((g) => `La banda ${g.name}.`)].join(" "),
      id,
    );
  news
    .query(
      "INSERT INTO incidents VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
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
      i.target,
      i.spot,
      JSON.stringify(i.people),
      told.happened ?? null,
      told.evidence ?? null,
      told.news ?? null,
    );
  for (const g of i.groups)
    news
      .query("INSERT INTO incident_groups VALUES (?, ?, ?)")
      .run(id, g.name, g.role);
}

test("the reader's answers date a crime, and an undated memory tells no act", () => {
  const { news } = site();
  const told = (id: number, story: Partial<Incident>) =>
    addStory(news, id, "2026-06-10", { province: "Virú", ...story });
  told(5, {
    outcome: "condena",
    happened: "2024-08",
    news: "paso",
    summary: "Condenan a un hombre por matar a un pescador en la playa.",
  });
  told(6, {
    happened: "2026-06",
    news: "nuevo",
    summary: "Matan a una comerciante en la puerta de su bodega.",
  });
  told(7, {
    news: "recuerdo",
    summary: "Un alcalde fue asesinado durante una fiesta patronal.",
  });
  told(8, {
    outcome: "captura",
    happened: "2027-01-01",
    news: "paso",
    summary: "Detienen a dos sospechosos del crimen de un ganadero.",
  });
  told(9, {
    outcome: "incautacion",
    happened: "2026-06-10",
    news: "nuevo",
    summary: "Decomisan cartuchos dentro de un camión frutero.",
  });
  buildActs(news, PLACES);
  expect(
    news
      .query("SELECT id, date, dated, moved FROM acts WHERE id > 4 ORDER BY id")
      .values(),
  ).toEqual([
    [5, "2024-08-01", 2, "2026-06-10"],
    [6, "2026-06-10", 0, null],
    [8, "2026-06-10", 0, null],
    [9, "2026-06-10", 1, null],
  ]);
});

test("stories about one act become one act, and a later look-alike stays apart", async () => {
  const { news, get } = site();
  const write = news.query("UPDATE articles SET text = ? WHERE id = ?");
  write.run(
    "Hubo un ataque. Sería obra de (“Los Ejemplos” del Norte). Nadie habló.",
    1,
  );
  const filler = "según dijo la Policía ".repeat(30);
  write.run(`${filler}cayeron Los Ejemplos del Norte ${filler}.`, 2);
  const { acts } = await get("/acts");
  expect(
    acts.map((a: any) => [a.id, a.date, a.dated, a.ubigeo, a.stories]),
  ).toEqual([
    [4, "2026-05-20", 0, "130102", 1],
    [3, "2026-03-04", 0, "131201", 1],
    [1, "2026-03-02", 1, "130102", 2],
  ]);
  const { act, sources } = await get("/acts/2");
  expect(act).toMatchObject({
    id: 1,
    outcome: "captura",
    weapon: "pistola",
    target: "transporte",
    spot: "Asentamiento Río Seco",
    // Two stories, two counts of the dead: the higher one stays.
    people: { muertos: 5, heridos: 1, detenidos: 2 },
  });
  expect(act.groups).toEqual([
    {
      id: expect.any(Number),
      name: expect.any(String),
      role: "presunto_autor",
      backing: "uno",
    },
  ]);
  expect(act.arms).toBe("fuego");
  expect(sources.map((s: any) => s.url)).toEqual([
    "https://diario.test/1",
    "https://diario.test/2",
  ]);
  const [whole, cut] = sources.map((s: any) => s.quotes);
  expect(whole).toEqual(["Sería obra de (“Los Ejemplos” del Norte)."]);
  expect(cut).toEqual([
    expect.stringMatching(
      /^… .*Policía cayeron Los Ejemplos del Norte según .* …$/,
    ),
  ]);
  expect(cut[0].length).toBeLessThan(400);
});

test("a trial months later joins its crime, which keeps its date and place", async () => {
  const { news, get } = site();
  addStory(news, 5, "2026-09-10", {
    outcome: "condena",
    date: "2026-09-09",
    summary:
      "Condenan a los autores del ataque armado que dejó cuatro muertos en Río Seco.",
  });
  buildActs(news, PLACES);

  const asked: number[][] = [];
  const answers: Record<number, Partial<Verdict>> = {
    1: {},
    3: { ocurrio: "2024-05", mismo: [1] },
    5: { mismo: [1], ocurrio: "2026-12" },
  };
  const matcher = new CrimeMatcher(news, async (questions) => {
    asked.push(questions.map((q) => q.hecho.id).sort());
    return questions.flatMap(({ hecho: { id } }) =>
      answers[id] ? [{ id, mismo: [], ocurrio: null, ...answers[id] }] : [],
    );
  });
  expect(await matcher.round()).toBe(3);
  buildActs(news, PLACES);

  const { act, steps, sources } = await get("/acts/5");
  expect(act).toMatchObject({
    id: 1,
    outcome: "condena",
    date: "2026-03-02",
    ubigeo: "130102",
    stories: 3,
    moved: "2026-09-09",
  });
  expect(steps.map((s: any) => [s.date, s.outcome, s.stories])).toEqual([
    ["2026-03-02", "captura", 2],
    ["2026-09-09", "condena", 1],
  ]);
  expect(sources.map((s: any) => s.step)).toEqual([1, 1, 5]);
  // The model may only choose among the acts it was shown.
  const older = (await get("/acts/3")).act;
  expect([older.id, older.date, older.dated]).toEqual([3, "2024-05-01", 2]);

  const autumn = "from=2026-08-01&to=2026-10-31";
  expect((await get(`/acts?${autumn}`)).acts).toEqual([]);
  expect((await get(`/acts/summary?${autumn}`)).moved).toBe(1);
  const { acts } = await get(`/acts?${autumn}&moved=1`);
  expect(acts.map((a: any) => a.id)).toEqual([1]);

  // The act the model skipped is asked about again, and no other.
  answers[4] = {};
  await matcher.round();
  expect(asked).toEqual([[1, 3, 4, 5], [4]]);
  expect(await matcher.round()).toBe(0);

  // A story read again starts without the links of its old reading.
  news.exec("DELETE FROM incidents WHERE id = 5");
  buildActs(news, PLACES);
  expect((await get("/acts/1")).act).toMatchObject({ stories: 2, moved: null });
});
test("two tellings of one attack in other words are compared, one of other days is not", async () => {
  const { news } = site();
  const blast = (id: number, published: string, summary: string) =>
    addStory(news, id, published, { summary } as never);
  const chicago =
    "Desconocidos detonaron dinamita frente a una boutique en la urbanización Chicago, con daños materiales.";
  const galvez =
    "Vecinos de la calle José Gálvez despertaron de madrugada por una explosión que rompió vidrios de varios locales y una boutique.";
  blast(5, "2026-12-18", chicago);
  blast(6, "2026-12-19", galvez);
  blast(7, "2026-10-02", galvez.replace("José Gálvez", "Unión"));
  buildActs(news, PLACES);
  const offered = new Map<number, number[]>();
  await new CrimeMatcher(news, async (questions) => {
    for (const { hecho, candidatos } of questions)
      offered.set(
        hecho.id,
        candidatos.map((c) => c.id),
      );
    return [];
  }).round();
  expect(offered.get(5)).toContain(6);
  expect(offered.get(5)).not.toContain(7);
});

test("a crime takes its motive from the one story that gives it", async () => {
  const { news, get } = site();
  const summary =
    "Desconocidos lanzaron una granada contra una pollería de la avenida Perú.";
  const day = "2026-08-10";
  addStory(news, 5, day, { crime: "ataque_armado", date: day, summary });
  addStory(news, 6, day, { crime: "ataque_armado", date: day, summary });
  addStory(news, 7, day, { crime: "otro", date: day, summary });
  buildActs(news, PLACES);
  expect((await get("/acts/5")).act).toMatchObject({
    crime: "ataque_armado",
    stories: 3,
  });
  addStory(news, 8, day, { crime: "extorsion", date: day, summary });
  buildActs(news, PLACES);
  expect((await get("/acts/5")).act).toMatchObject({
    crime: "extorsion",
    stories: 4,
  });
});

test("two tellings of one day are one step, and give the day a later story omits", async () => {
  const { news, get } = site();
  addStory(news, 5, "2026-09-10", {
    outcome: "investigacion",
    date: "2024-05-28",
    summary:
      "Una granada estalló frente a la empresa que se negó a pagar cupos.",
  });
  addStory(news, 6, "2026-09-10", {
    outcome: "investigacion",
    date: "2024-05-28",
    summary: "Indagan quién exigió cupos a una firma de transportes en Virú.",
  });
  const matcher = new CrimeMatcher(news, async (questions) =>
    questions.map(({ hecho: { id } }) => ({
      id,
      mismo: id === 3 ? [5, 6] : [],
      ocurrio: id === 3 ? "2024-05" : null,
    })),
  );
  buildActs(news, PLACES);
  await matcher.round();
  buildActs(news, PLACES);

  const { act, steps } = await get("/acts/3");
  expect([act.date, act.dated, act.stories]).toEqual(["2024-05-28", 1, 3]);
  expect(steps.map((s: any) => [s.date, s.stories])).toContainEqual([
    "2024-05-28",
    2,
  ]);
});

test("an old crime keeps its year, and its arrest today is news of the period", async () => {
  const { news, get } = site();
  const dates = async (id: number, outcome: string, summary: string) => {
    addStory(news, id, "2026-09-02", { outcome, summary } as never);
    buildActs(news, PLACES);
    const { act } = await get(`/acts/${id}`);
    return [act.date, act.dated, act.moved];
  };
  const crime = "el asesinato de un abogado ocurrido en marzo de 2023";
  expect(
    await dates(5, "captura", `La Policía capturó a un acusado por ${crime}.`),
  ).toEqual(["2023-01-01", 3, "2026-09-02"]);
  expect(
    await dates(6, "captura", "En 2017 un hombre fue arrestado por un asalto."),
  ).toEqual(["2017-01-01", 3, null]);
  // A year the story shares is no old crime, and one it is "since" is no date.
  const now = "Balean a un taxista; en 2024 mataron a otro y en 2026 a tres.";
  expect(await dates(7, "ataque", now)).toEqual(["2026-09-02", 0, null]);
  const since = "Capturan a un hombre con orden de captura desde 2021.";
  expect(await dates(8, "captura", since)).toEqual(["2026-09-02", 0, null]);
});

test("an arrest for two crimes of different years does not make them one", async () => {
  const { news, app, get } = site();
  addStory(news, 5, "2026-10-02", {
    outcome: "condena",
    date: null,
    summary: "Condenan al cabecilla por matar a una comerciante en un mercado.",
  });
  addStory(news, 6, "2026-09-01", {
    outcome: "captura",
    date: "2026-09-01",
    summary: "Detienen en Bolivia al jefe de la banda, con dos procesos.",
  });
  news.exec("INSERT INTO compared VALUES (5, '2020-03')");
  // The model saw the arrest in both crimes, and more often in the attack.
  news.exec(
    "INSERT INTO crime_links (incident_id, other_id) VALUES (5, 6), (1, 6), (2, 6)",
  );
  buildActs(news, PLACES);
  const attack = (await get("/acts/1")).act;
  expect([attack.stories, attack.outcome]).toEqual([3, "captura"]);
  expect((await get("/acts/5")).act).toMatchObject({
    id: 5,
    date: "2020-03-01",
    outcome: "condena",
  });

  // An analyst may know better.
  await app.request("/api/v1/acts/1/join", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ act: 5 }),
  });
  buildActs(news, PLACES);
  expect((await get("/acts/5")).act).toMatchObject({ id: 1, stories: 4 });
});

test("an analyst's word on what is one case outlives the rebuilds", async () => {
  const { news, app, get } = site();
  const post = async (path: string, body: object) =>
    (
      await app.request(`/api/v1${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    ).status;
  const acts = async () =>
    (await get("/acts")).acts.map((a: any) => [a.id, a.stories]);
  const leaving = async () =>
    (await get("/acts/1")).sources.map((s: any) => s.leaving);
  // The case holds stories 1 and 2, and something must stay in it.
  expect(await post("/acts/1/take-out", { incidents: [1, 2] })).toBe(422);
  expect(await post("/acts/1/take-out", { incidents: [3] })).toBe(422);
  expect(await post("/acts/1/take-out", { incidents: [2] })).toBe(200);
  expect(await leaving()).toEqual([false, true]);
  expect(await post("/acts/1/join", { act: 1 })).toBe(200);
  expect(await leaving()).toEqual([false, false]);

  await post("/acts/1/take-out", { incidents: [2] });
  // A new story like both, and the model, would each bring them together.
  addStory(news, 5, "2026-03-05", {
    district: "El Porvenir",
    summary:
      "Capturan a dos por el ataque armado contra una vivienda que dejó cuatro muertos en Río Seco.",
  });
  news.exec("INSERT INTO crime_links (incident_id, other_id) VALUES (1, 2)");
  buildActs(news, PLACES);
  const apart = await acts();
  expect(apart).toHaveLength(4);
  const { act, separated } = await get("/acts/2");
  expect(act.id).toBe(2);
  expect(separated.map((a: any) => a.id)).toEqual([1]);

  expect(await post("/acts/2/join", { act: 1 })).toBe(200);
  expect(await post("/acts/1/join", { act: 3 })).toBe(200);
  buildActs(news, PLACES);
  expect(await acts()).toEqual([
    [4, 1],
    [1, 4],
  ]);
});

test("cases near in time and place that share something rare are suggested", async () => {
  const { news, get } = site();
  const like = (id: number, day: string, told: Partial<Incident>) =>
    addStory(news, id, day, {
      crime: "extorsion",
      summary: `Hecho ${id}: ${["bodega", "colegio", "paradero", "obra", "grifo", "chifa"][id - 5]}`,
      ...told,
    });
  const bomb = { weapon: "dinamita", district: "El Porvenir" };
  like(5, "2026-08-01", bomb);
  like(6, "2026-08-20", { ...bomb, weapon: "Granada de guerra" });
  // Only the explosives, only the district, or too long before.
  like(7, "2026-08-22", { weapon: "dinamita", district: null });
  like(8, "2026-08-12", { district: "El Porvenir" });
  like(9, "2026-05-01", bomb);
  buildActs(news, PLACES);
  const { similar } = await get("/acts/5/similar");
  expect(similar.map((s: any) => [s.act.id, s.shared])).toEqual([
    [6, ["explosivos", "distrito"]],
  ]);
});

test("the state of a case is a count and a filter", async () => {
  const { get } = site();
  expect((await get("/acts/summary?state=captura")).states).toEqual([
    ["abierto", 2],
    ["captura", 1],
  ]);
  const { acts } = await get("/acts?state=abierto");
  expect(acts.map((a: any) => a.id)).toEqual([4, 3]);
});

test("a group shows whom it appears with, how, and who accuses it", async () => {
  const { news, get } = site();
  const tell = (
    id: number,
    day: string,
    outlet: string,
    groups: Incident["groups"],
  ) => {
    // One day is one act, and different days are not.
    addStory(news, id, day, { summary: `Atentado del ${day}`, groups });
    news.query("UPDATE articles SET outlet = ? WHERE id = ?").run(outlet, id);
  };
  const by = (name: string, role = "presunto_autor") =>
    ({ name, role }) as Incident["groups"][number];
  const [x, y] = ["Los Equis", "Los Ye"];
  tell(5, "2026-01-01", "Correo", [by(x), by(y)]);
  tell(6, "2026-01-01", "Correo", [by(x)]);
  tell(7, "2026-02-01", "Correo", [by(x), by(y, "rival")]);
  // The second outlet names the group without blaming it, so one accuses it.
  tell(8, "2026-02-01", "RPP", [by(x, "mencionado")]);
  tell(9, "2026-04-01", "Correo", [by(x), by(y, "mencionado")]);
  tell(10, "2026-04-01", "RPP", [by(x, "autor")]);
  tell(11, "2026-06-01", "Policía Nacional", [by(x)]);
  buildActs(news, PLACES);
  const { groups } = await get("/groups");
  const [equis, ye] = [x, y].map(
    (name) => groups.find((g: any) => g.name === name).id,
  );
  const { relations, backing } = await get(`/acts/summary?group=${equis}`);
  expect(relations.map((r: any) => [r.kind, r.name, r.acts])).toEqual([
    ["junto", y, 1],
    ["mencion", y, 1],
    ["rival", y, 1],
  ]);
  expect(backing).toEqual([
    ["uno", 2],
    ["oficial", 1],
    ["varios", 1],
  ]);
  const acts = async (filter: string) =>
    (await get(`/acts?group=${equis}&${filter}`)).acts.map((a: any) => a.id);
  expect(await acts(`with=rival-${ye}`)).toEqual([7]);
  expect(await acts("backing=varios")).toEqual([9]);
  expect(await acts("backing=uno")).toEqual([7, 5]);
});

test("a brief tells the most reported acts, a state body's story first", async () => {
  const { news, get } = site();
  // Act 1 has the stories 1 and 2, and the older one is the police's.
  news.exec("UPDATE articles SET outlet = 'Policía Nacional' WHERE id = 1");
  const brief = async (filter: string) =>
    (await get(`/acts/brief${filter}`)).acts;
  const [first, ...rest] = await brief("");
  expect(first.id).toBe(1);
  expect(first.sources.map((s: any) => s.url)).toEqual([
    "https://diario.test/1",
    "https://diario.test/2",
  ]);
  expect(rest.map((a: any) => a.id)).toEqual([4, 3]);
  const left = await brief("?sin=1,4&crime=extorsion");
  expect(left.map((a: any) => a.id)).toEqual([3]);
});

test("a spent quota leaves the acts waiting for the comparison", async () => {
  const { news } = site();
  let spent = true;
  const matcher = new CrimeMatcher(news, async (questions) => {
    if (spent) throw new OutOfQuota();
    return questions.map((q) => ({
      id: q.hecho.id,
      mismo: [],
      ocurrio: null,
    }));
  });
  await expect(matcher.round()).rejects.toThrow(OutOfQuota);
  spent = false;
  expect(await matcher.round()).toBe(3);
});

test("the ZIP holds the filtered acts and their original pages, linked", async () => {
  const { app, pages, get } = site();
  // Not UTF-8: the copy must keep the outlet's bytes.
  const original = Uint8Array.from([0x3c, 0x70, 0x3e, 0xf1, 0x00, 0xff]);
  for (const id of [1, 3])
    pages.keep(
      {
        id,
        outlet: "Diario",
        url: `https://diario.test/${id}`,
        published: null,
      },
      original,
      "text/html",
    );
  const res = await app.request("/api/v1/acts.zip?place=1301&to=2026-04-01");
  const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
  // Story 2 has no page yet, and story 3 is outside the filter.
  expect(Object.keys(files)).toEqual(["hechos.xlsx", "noticias/1.html"]);
  expect(files["noticias/1.html"]).toEqual(original);
  const book = unzipSync(files["hechos.xlsx"]!);
  expect(strFromU8(book["xl/worksheets/_rels/sheet2.xml.rels"]!)).toContain(
    'Target="noticias/1.html"',
  );
  expect(strFromU8(book["xl/worksheets/sheet1.xml"]!)).toContain(
    "5 muertos, 1 herido, 2 detenidos",
  );
  expect(strFromU8(book["xl/worksheets/sheet2.xml"]!)).toContain("No incluida");

  const page = await app.request("/api/v1/stories/1/page");
  expect(page.headers.get("content-disposition")).toStartWith("attachment");
  expect(new Uint8Array(await page.arrayBuffer())).toEqual(original);
  expect((await app.request("/api/v1/stories/2/page")).status).toBe(404);
  expect((await get("/stories/1")).story.page).toBeString();
  expect((await get("/stories/2")).story.page).toBeNull();
});

test("the filters narrow the list and its summary alike", async () => {
  const { get } = site();
  for (const [query, ids] of [
    ["place=1301", [4, 1]],
    ["place=1312&crime=extorsion", [3]],
    ["from=2026-03-03&to=2026-03-31", [3]],
    ["group=any", [3, 1]],
    ["target=transporte", [1]],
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

test("each count of the summary leaves its own filter out", async () => {
  const { get } = site();
  const query = "place=1312&crime=extorsion&from=2026-03-03&to=2026-03-31";
  const [chosen, all] = await Promise.all([
    get(`/acts/summary?${query}`),
    get("/acts/summary"),
  ]);
  expect(chosen.total).toBe(1);
  // Only the months ignore the period, and only the crimes ignore the crime.
  expect(chosen.months).toEqual(
    (await get("/acts/summary?place=1312&crime=extorsion")).months,
  );
  expect(chosen.crimes).toEqual(
    (await get("/acts/summary?place=1312&from=2026-03-03&to=2026-03-31"))
      .crimes,
  );
  expect(chosen.groups.map((g: any) => g.name)).toEqual(["Ejemplos Norte II"]);
  expect(all.groups).toEqual((await get("/groups")).groups);
});

test("a period can be the last days", async () => {
  const { news, get } = site();
  const today = new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
  news.query("UPDATE acts SET date = ? WHERE id = 3").run(today);
  const { acts } = await get("/acts?days=7");
  expect(acts.map((a: any) => a.id)).toEqual([3]);
  expect((await get("/acts/summary?days=7")).total).toBe(1);
});

test("the next places are those with most acts, tried on the months before", async () => {
  const { news, get } = site();
  const daysAgo = (days: number) =>
    new Date(Date.now() - 5 * 3_600_000 - days * 86_400_000)
      .toISOString()
      .slice(0, 10);
  const add = news.query(
    `INSERT INTO acts (crime, outcome, date, dated, ubigeo, summary, stories)
     VALUES ('robo', 'ataque', ?, 1, ?, '', 1)`,
  );
  const acts = (n: number, ubigeo: string | null, from: number) => {
    for (let i = 0; i < n; i++) add.run(daysAgo(from + (i % 20)), ubigeo);
  };
  // El Porvenir holds steady for six months, and Trujillo rises in the last.
  for (const month of [5, 35, 65, 95, 125, 155]) acts(12, "130102", month);
  acts(20, "130101", 5);
  acts(4, "1301", 5);

  const next = await get("/acts/next?crime=robo&days=7");
  expect(next.places).toMatchObject([
    { ubigeo: "130102", acts: 36, recent: 12, crime: { name: "robo" } },
    { ubigeo: "130101", acts: 20, recent: 20, group: null },
  ]);
  expect(next.unplaced).toBe(4);
  // Nothing pointed at Trujillo before its rise.
  expect(next.check).toEqual({ found: 36, acts: 56, named: 1 });
  expect(next.districts).toBe(3);

  const viru = await get("/acts/next?crime=robo&place=1312");
  expect(viru).toEqual({ places: [], unplaced: 0, districts: 1, check: null });
});

test("a period is counted beside as many days just before it", async () => {
  const { news, get } = site();
  // A date after the story came out is the reader's mistake.
  addStory(news, 5, "2026-03-01", { date: "2027-03-01", crime: "robo" });
  buildActs(news, PLACES);
  news.exec(
    "INSERT INTO readings (article_id, status, read_at) VALUES (1, 'read', ''), (2, 'unrelated', ''), (5, 'waiting', '')",
  );
  news.exec("INSERT INTO compared (incident_id) VALUES (1)");
  const period = "from=2026-03-03&to=2026-03-05";
  const { before, ...now } = await get(`/acts/summary?${period}`);
  expect(now.crimes).toEqual([["extorsion", 1]]);
  expect(before).toMatchObject({
    from: "2026-02-28",
    to: "2026-03-02",
    total: 2,
    read: [2, 0],
    compared: [0, 50],
  });
  expect(before.crimes.map(([crime]: any) => crime)).toContain("robo");
  expect(before.groups).toContainEqual({
    id: expect.any(Number),
    name: "Los Ejemplos del Norte",
    now: 0,
    before: 1,
  });
  // A period still running is compared up to today.
  const running = (await get("/acts/summary?days=2&to=2999-12-31")).before;
  expect(Date.parse(running.to) - Date.parse(running.from)).toBe(172_800_000);
  expect((await get("/acts/summary")).before).toBeNull();
  expect((await get(`/acts/summary?${period}&moved=1`)).before).toBeNull();
});

test("the days before count only what the press had told by then", async () => {
  const { news, get } = site();
  // With days=2 the period is three days long, and the one before ends 3 days ago.
  addStory(news, 5, dayAgo(4), { date: dayAgo(4), crime: "robo" });
  addStory(news, 6, dayAgo(1), { date: dayAgo(4), crime: "secuestro" });
  buildActs(news, PLACES);
  const { before } = await get("/acts/summary?days=2");
  expect(before.crimes).toEqual([["robo", 1]]);

  // A period that ended three days ago has had that much later news itself.
  const past = `from=${dayAgo(3)}&to=${dayAgo(3)}`;
  expect((await get(`/acts/summary?${past}`)).before.total).toBe(2);
});

test("the workbook holds the filtered acts with their places and sources", async () => {
  const { app } = site();
  const res = await app.request(
    "/api/v1/acts.xlsx?from=2026-03-03&to=2026-03-31",
  );
  const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
  const text = Object.values(files)
    .map((f) => strFromU8(f))
    .join("");
  for (const cell of [
    "Extorsión",
    "Virú",
    "Ejemplos Norte II, presunto autor (un solo medio)",
    "https://diario.test/3",
  ])
    expect(text).toContain(cell);
  expect(text).not.toContain("https://diario.test/1");
});

test("an analyst joins two groups, the join outlives a rebuild, and it can be undone", async () => {
  const { news, app, get } = site();
  const { groups } = await get("/groups");
  // "II" tells a splinter apart; quotes and articles do not.
  expect(groups.map((g: any) => [g.name, g.acts])).toEqual([
    ["Ejemplos Norte II", 1],
    ["Los Ejemplos del Norte", 1],
  ]);
  const [splinter, main] = groups;
  const join = (id: number, to: number | null) =>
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
    expect(profile.spellings).toEqual([
      { id: splinter.id, name: "Ejemplos Norte II" },
    ]);
    // A saved link to the old group opens the acts of both.
    const { acts } = await get(`/acts?group=${splinter.id}`);
    expect(acts.map((a: any) => a.id)).toEqual([3, 1]);
  }
  expect((await join(splinter.id, null)).status).toBe(200);
  buildActs(news, PLACES);
  expect((await get("/groups")).groups).toEqual(groups);
});

test("a person the reader took for a group makes none, and a quoted name does", async () => {
  const { news, get } = site();
  const names = async () =>
    (await get("/groups")).groups.map((g: any) => g.name);
  const name = "Juan Ejemplo Prueba";
  addStory(news, 5, "2026-06-01", { groups: [{ name, role: "autor" }] });
  buildActs(news, PLACES);
  expect(await names()).toContain(name);

  const write = news.query("UPDATE articles SET text = ? WHERE id = 5");
  write.run(`La víctima fue identificada como ${name}.`);
  buildActs(news, PLACES);
  expect(await names()).not.toContain(name);
  expect((await get("/acts/5")).sources[0].quotes).toEqual([]);

  write.run(`Firmaron la carta como “${name}”.`);
  buildActs(news, PLACES);
  expect(await names()).toContain(name);
});

test("spellings that sound alike are one group, and close names are suggested", async () => {
  const { news, get } = site();
  const tell = (name: string) => {
    const id = news
      .query<{ n: number }, []>("SELECT max(id) + 1 n FROM articles")
      .get()!.n;
    addStory(news, id, `2026-0${id}-01`, {
      crime: "robo",
      district: "Trujillo",
      summary: `Caso ${id}`,
      groups: [{ name, role: "autor" }],
    });
  };
  for (const name of [
    "Los Chuckys",
    "Los Chukis",
    "Los Chukis de Moche",
    "Desconocidos",
  ])
    tell(name);
  // A row an older rule saved, hidden and with a spelling joined to it.
  news.exec(`INSERT INTO groups (id, key, name, hidden) VALUES (90, 'chuckys', 'Los Chuckys', 0), (91, 'chukis', 'Los Chukis', 1);
    INSERT INTO groups (id, key, name, joined_to) VALUES (92, 'chuk rojo', 'Chuk Rojo', 91)`);
  buildActs(news, PLACES);
  expect(
    news.query("SELECT id, hidden FROM groups WHERE key = 'chuki'").all(),
  ).toEqual([{ id: 90, hidden: 1 }]);
  expect(
    news.query("SELECT joined_to FROM groups WHERE id = 92").get(),
  ).toEqual({ joined_to: 90 });

  news.exec("UPDATE groups SET hidden = 0");
  const { groups } = await get("/groups");
  const names = groups.map((g: any) => g.name);
  expect(names).not.toContain("Desconocidos");
  expect(groups.find((g: any) => g.id === 90).acts).toBe(2);
  const place = groups.find((g: any) => g.name === "Los Chukis de Moche");
  expect((await get("/groups/90")).similar).toEqual([place.id]);
  expect((await get(`/groups/${place.id}`)).similar).toEqual([90]);
});

test("a number in a name reads the same however it is written", async () => {
  const { news, get } = site();
  const names = [
    "Los 80",
    "Los Ochenta",
    "Los Raqueteros del 05 de Octubre",
    "Los Raqueteros del 5 de Octubre",
    "Hombre de 24 años",
  ];
  names.forEach((name, i) =>
    addStory(news, 5 + i, `2026-06-0${i + 1}`, {
      groups: [{ name, role: "autor" }],
    }),
  );
  buildActs(news, PLACES);
  const { groups } = await get("/groups");
  const told = groups.map((g: any) => g.name.toLowerCase());
  expect(told.filter((n: string) => /80|ochenta/.test(n))).toHaveLength(1);
  expect(told.filter((n: string) => n.includes("octubre"))).toHaveLength(1);
  expect(told.filter((n: string) => n.includes("años"))).toEqual([]);
});

test("the search finds a story by its text and opens it whole", async () => {
  const { get } = site();
  const found = await get("/stories?q=granada");
  expect(found.total).toBe(1);
  expect(found.stories[0].snippet).toContain("\u0002granada\u0003");
  const { story, acts } = await get(`/stories/${found.stories[0].id}`);
  expect(story.text).toBe(
    `${STORIES[2]![1].summary} La banda Ejemplos Norte II.`,
  );
  expect(acts.map((a: any) => a.id)).toEqual([3]);
  expect((await get('/stories?q="*')).total).toBe(0);
});

test("the search counts and orders only the stories inside the dates", async () => {
  const { get } = site();
  const ids = async (filter: string) => {
    const { total, stories } = await get(`/stories?q=ataque+armado${filter}`);
    expect(total).toBe(stories.length);
    return stories.map((s: any) => s.id);
  };
  expect((await ids("")).sort()).toEqual([1, 2, 4]);
  expect(await ids("&order=date")).toEqual([4, 2, 1]);
  expect(await ids("&order=date&to=2026-03-31")).toEqual([2, 1]);
  expect(await ids("&from=2026-03-04&to=2026-03-31")).toEqual([2]);
});
