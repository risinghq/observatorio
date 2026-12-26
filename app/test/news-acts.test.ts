import type { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { strFromU8, unzipSync } from "fflate";

import { createApp } from "../src/api.ts";
import { buildActs, describeAgain } from "../src/news/acts.ts";
import { dayAgo } from "../src/news/acts-query.ts";
import {
  OutOfQuota,
  READING_VERSION,
  type Incident,
} from "../src/news/incidents.ts";
import { Places } from "../src/news/places.ts";
import { cleanReasons } from "../src/news/reasons.ts";
import { CrimeMatcher, type Verdict } from "../src/news/same-crime.ts";
import {
  ATTACKS_NEAR,
  LONE,
  MASSACRES,
  NEAR,
  PairMatcher,
  RECALLED,
  SPLIT,
  type Pair,
} from "../src/news/split-crime.ts";
import { countVoices } from "../src/news/voices.ts";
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
      weapon: "fusil",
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
  news
    .query(
      "INSERT OR REPLACE INTO readings (article_id, status, read_at, version) VALUES (?, 'read', '', ?)",
    )
    .run(id, READING_VERSION);
}

/** The reader answers again for one of the first stories. */
function readAgain(news: Database, id: number, told: Partial<Incident> = {}) {
  news.exec(`DELETE FROM incident_groups WHERE incident_id = ${id};
    DELETE FROM incidents WHERE id = ${id}; DELETE FROM articles WHERE id = ${id}`);
  const [published, first] = STORIES[id - 1]!;
  addStory(news, id, published, { ...first, ...told });
}

/** What the model says of one story: the case it is of, or none. */
const verdict = (
  id: number,
  caso: number | null = null,
  por_que = "",
): Verdict => ({ id, por_que, caso, seguro: true });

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
      .query(
        `SELECT incident_id, date, dated, moved FROM acts
         JOIN act_members ON act_id = acts.id WHERE incident_id > 4 ORDER BY 1`,
      )
      .values(),
  ).toEqual([
    [5, "2024-08-01", 2, "2026-06-10"],
    [6, "2026-06-10", 0, null],
    [8, "2026-06-10", 4, "2026-06-10"],
    [9, "2026-06-10", 1, null],
  ]);
});

test("a case gives what was read of its attack, and nothing read of old stories", async () => {
  const { news, get } = site();
  const { id } = news
    .query<{ id: number }, []>("SELECT min(id) id FROM acts")
    .get()!;
  news.exec(`UPDATE acts SET target = 'transporte' WHERE id = ${id};
    INSERT INTO attacks (act_id, stories, amount, currency, period, attackers, vehicle)
      VALUES (${id}, 1, 5, 'soles', 'diario', 2, 'moto');
    INSERT INTO threats (act_id, threat) VALUES (${id}, 'disparos');
    INSERT INTO scenes (act_id, stories, hour, setting, doing)
      VALUES (${id}, 1, 22, 'paradero', 'trabajando');
    INSERT INTO victims VALUES (${id}, 'herido', 'hombre', 30, 'mototaxista');
    INSERT INTO act_companies (act_id, company, name)
      VALUES (${id}, 'ejemplo', 'Ejemplo')`);
  const detail = async () => (await get(`/acts/${id}`)).detail;
  expect(await detail()).toEqual({
    amount: 5,
    currency: "soles",
    period: "diario",
    attackers: 2,
    vehicle: "moto",
    motive: null,
    hour: 22,
    shift: null,
    setting: "paradero",
    threats: ["disparos"],
    victims: [{ harm: "herido", sex: "hombre", age: 30, trade: "mototaxista" }],
    companies: ["Ejemplo"],
  });

  news.exec(`UPDATE attacks SET stories = NULL; UPDATE scenes SET stories = NULL;
    UPDATE acts SET target = 'comercio'`);
  expect(await detail()).toMatchObject({
    amount: null,
    hour: null,
    threats: [],
    victims: [],
    companies: [],
  });
});

test("an attack a round-up names in passing opens no act", () => {
  const { news } = site();
  const vague = { province: "Virú", happened: "2026-06" } as const;
  addStory(news, 5, "2026-06-10", {
    ...vague,
    summary: "Atacaron buses de la empresa Ejemplo Uno.",
  });
  addStory(news, 6, "2026-06-10", {
    ...vague,
    spot: "terminal de Virú",
    summary: "Balearon la boletería de Ejemplo Dos.",
  });
  addStory(news, 7, "2026-06-10", {
    ...vague,
    district: "Virú",
    summary: "Quemaron un camión cargado de espárragos.",
  });
  const opened = () =>
    news
      .query(
        "SELECT incident_id FROM act_members WHERE act_id IS NOT NULL AND incident_id > 4 ORDER BY 1",
      )
      .values()
      .flat();
  news.exec("UPDATE incidents SET article_id = 5 WHERE id IN (6, 7)");
  buildActs(news, PLACES);
  expect(opened()).toEqual([6, 7]);

  // The same few words, alone in their story, are its news.
  addStory(news, 8, "2026-06-20", {
    ...vague,
    summary: "Hieren a un pescador frente al mar.",
  });
  buildActs(news, PLACES);
  expect(opened()).toEqual([6, 7, 8]);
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
  const why = "Los mismos cuatro muertos en Río Seco.";
  const answers: Record<number, Verdict> = {
    1: verdict(1),
    // Not a case it was offered, so this is no answer.
    2: verdict(2, 99),
    5: verdict(5, 1, why),
  };
  const matcher = new CrimeMatcher(news, async (questions) => {
    asked.push(questions.map((q) => q.noticia.id).sort());
    return questions.flatMap(({ noticia: { id } }) => answers[id] ?? []);
  });
  await matcher.round();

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
    ["2026-03-02", "ataque", 1],
    ["2026-03-05", "captura", 1],
    ["2026-09-09", "condena", 1],
  ]);
  expect(sources.map((s: any) => s.step)).toEqual([1, 2, 5]);
  expect(sources[2]).toMatchObject({ how: "modelo", why, sure: true });
  expect((await get("/acts/3")).act).toMatchObject({ id: 3, stories: 1 });

  const autumn = "from=2026-08-01&to=2026-10-31";
  expect((await get(`/acts?${autumn}`)).acts).toEqual([]);
  expect((await get(`/acts/summary?${autumn}`)).moved).toBe(1);
  const { acts } = await get(`/acts?${autumn}&moved=1`);
  expect(acts.map((a: any) => a.id)).toEqual([1]);

  // The stories without an answer are asked about again, and no other.
  answers[2] = verdict(2);
  answers[4] = verdict(4);
  asked.length = 0;
  await matcher.round();
  expect(asked.flat().sort()).toEqual([2, 4]);
  expect(await matcher.round()).toBe(0);

  // A story that no longer tells of a crime leaves the case.
  news.exec("DELETE FROM incidents WHERE id = 5");
  buildActs(news, PLACES);
  expect((await get("/acts/1")).act).toMatchObject({ stories: 2, moved: null });
});

test("a story read again goes back to its case, and the case keeps its number", async () => {
  const { news, get } = site();
  // Even the story that opened the case.
  readAgain(news, 1, { summary: "Mataron a cuatro personas en una casa." });
  readAgain(news, 3, { crime: "robo" });
  buildActs(news, PLACES);
  expect((await get("/acts/1")).act).toMatchObject({ id: 1, stories: 2 });
  expect((await get("/acts/3")).act).toMatchObject({ id: 3, crime: "robo" });
});

test("a case joins another, or is split, while one of its stories is read again", async () => {
  const { news, app, get } = site();
  const told = {
    outcome: "condena",
    district: "El Porvenir",
    summary: "Condenan a un sospechoso por el ataque armado en Río Seco.",
  } as const;
  for (const id of [5, 6, 7]) addStory(news, id, "2026-03-06", told);
  buildActs(news, PLACES);
  expect((await get("/acts/7")).act).toMatchObject({ id: 5, stories: 3 });

  news.exec("DELETE FROM incidents WHERE id = 7");
  const split = await app.request("/api/v1/acts/5/take-out", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ incidents: [5] }),
  });
  expect(split.status).toBe(200);

  news.exec("UPDATE act_members SET asked = 0 WHERE incident_id = 6");
  const failed: string[] = [];
  await new CrimeMatcher(
    news,
    async (questions) =>
      questions.map(({ noticia: { id } }) => verdict(id, id === 6 ? 1 : null)),
    (line) => failed.push(line),
  ).round();
  expect(failed).toEqual([]);
  expect((await get("/acts/5")).act).toMatchObject({ id: 1, stories: 3 });

  news.exec("DELETE FROM articles WHERE id = 7");
  addStory(news, 7, "2026-03-06", told);
  buildActs(news, PLACES);
  expect((await get("/acts/5")).act).toMatchObject({ id: 1, stories: 4 });
});

test("a reason the model gives keeps no name of a person", async () => {
  const { news, get } = site();
  addStory(news, 5, "2026-03-06", {
    outcome: "captura",
    district: "El Porvenir",
    summary: "Detienen a otro sospechoso del ataque armado en Río Seco.",
  });
  buildActs(news, PLACES);
  // No list knows these names, and no story introduces them.
  const reason = "Mismo ataque en Río Seco: justicia por Qory y Wayra Prueba.";
  await new CrimeMatcher(news, async (questions) =>
    questions.map(({ noticia: { id } }) =>
      verdict(id, id === 5 ? 1 : null, reason),
    ),
  ).round();
  const why = async () => (await get("/acts/1")).sources.at(-1).why;
  const clean = "Mismo ataque en Río Seco: justicia por [nombre omitido].";
  expect(await why()).toBe(clean);

  // One stored before the rule loses them when the reader starts.
  news.query("UPDATE act_members SET why = ? WHERE why = ?").run(reason, clean);
  expect(cleanReasons(news)).toBe(1);
  expect(await why()).toBe(clean);
  expect(cleanReasons(news)).toBe(0);
});

test("two tellings of one attack in other words are compared, one of other days is not", async () => {
  const { news, get } = site();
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
    for (const { noticia, candidatos } of questions)
      offered.set(
        noticia.id,
        candidatos.map((c) => c.id),
      );
    return [];
  }).round();
  expect(offered.get(5)).toContain(6);
  expect(offered.get(5)).not.toContain(7);

  // The model answers with a story's own case when the call shows it.
  await new CrimeMatcher(news, async (questions) => {
    const shown = questions.flatMap((q) => q.candidatos.map((c) => c.id));
    return questions.map(({ noticia: { id } }) => {
      const other = ({ 5: 6, 6: 5 } as Record<number, number>)[id] ?? null;
      return verdict(id, shown.includes(id) ? id : other);
    });
  }).round();
  expect((await get("/acts/6")).act).toMatchObject({ id: 5, stories: 2 });
});

test("a missed match is found by one second look, and a doubt joins nothing", async () => {
  const { news, get } = site();
  const day = "2026-10-24";
  const bus = (id: number, summary: string) =>
    addStory(news, id, day, { date: day, summary });
  bus(5, "Balean un bus de la empresa El Triángulo y hieren a su chofer.");
  bus(6, "Sujetos en moto disparan al chofer de El Triángulo con pasajeros.");
  bus(7, "La empresa El Triángulo suspende sus rutas tras un ataque armado.");
  buildActs(news, PLACES);

  const asked: number[] = [];
  let answers: Record<number, Verdict> = {};
  const matcher = new CrimeMatcher(news, async (questions) =>
    questions.map(({ noticia: { id } }) => {
      asked.push(id);
      return answers[id] ?? verdict(id);
    }),
  );
  // No act has its second look before its stories had their first.
  expect(await matcher.secondRound()).toBe(0);
  while (await matcher.round());
  asked.length = 0;

  answers = { 6: verdict(6, 5), 7: { ...verdict(7, 5), seguro: false } };
  while (await matcher.secondRound());
  expect(asked.filter((id) => id > 4).sort()).toEqual([5, 6, 7]);
  expect((await get("/acts/6")).act).toMatchObject({ id: 5, stories: 2 });
  expect((await get("/acts/7")).act).toMatchObject({ id: 7, stories: 1 });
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

test("a story's halves are one case when the model, reading it, is sure twice", async () => {
  const { news, app, get } = site();
  const day = "2026-08-10";
  // Each story tells a raid as two cases: the arms found, and why it came.
  const halves = [
    [20, 5, "trafico_armas", day],
    [21, 5, "extorsion", day],
    [22, 6, "trafico_armas", "2026-09-20"],
    [23, 6, "extorsion", "2026-06-01"],
  ] as const;
  for (const story of [5, 6]) {
    addStory(news, story, day, { crime: "otro", summary: `Nota ${story}.` });
    news.exec(`DELETE FROM incidents WHERE article_id = ${story}`);
    news.exec(
      `UPDATE articles SET text = 'Cayó la banda ${story}.' WHERE id = ${story}`,
    );
  }
  for (const [id, story, crime, date] of halves)
    news.exec(`INSERT INTO incidents SELECT ${id}, ${story}, '${crime}', 'captura',
      '${date}', department, province, district, 'Caso ${id}.', method, weapon,
      target, spot, '{}', happened, evidence, news FROM incidents WHERE id = 1`);
  buildActs(news, PLACES);

  const asked: Pair[] = [];
  let doubts = true;
  const matcher = new PairMatcher(news, LONE, async (pairs) => {
    asked.push(...pairs);
    const alone = asked.length > pairs.length;
    return pairs.map(({ id }) => ({
      id,
      por_que: "",
      mismo: true,
      seguro: !(alone && doubts),
    }));
  });
  // The raid of story 6 and a crime of two months before are not asked about.
  expect(await matcher.round()).toBe(1);
  expect(asked[0]!.nota).toContain("Cayó la banda 5.");
  expect((await get("/acts/6")).act).toMatchObject({ id: 6 });
  expect(await matcher.round()).toBe(0);

  doubts = false;
  news.exec("DELETE FROM act_pairs");
  expect(await matcher.round()).toBe(1);
  expect((await get("/acts/6")).act).toMatchObject({
    id: 5,
    crime: "extorsion",
    stories: 1,
  });

  const parted = await app.request("/api/v1/acts/5/take-out", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ incidents: [21] }),
  });
  expect(parted.status).toBe(200);
  expect(await matcher.round()).toBe(0);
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
    questions.map(({ noticia: { id } }) =>
      verdict(id, { 6: 5, 7: 5 }[id] ?? null),
    ),
  );
  addStory(news, 7, "2026-09-12", {
    outcome: "captura",
    happened: "2024-05",
    news: "paso",
    summary:
      "Cae el acusado de la granada contra la empresa que no pagó cupos.",
  });
  buildActs(news, PLACES);
  await matcher.round();

  const { act, steps } = await get("/acts/5");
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

test("an arrest for a crime of an unknown day is no crime of the period, a seizure is", async () => {
  const { news, get } = site();
  const arrest = { outcome: "captura", news: "paso", date: "2026-09-01" };
  addStory(news, 5, "2026-09-02", {
    ...arrest,
    summary: "Capturan en Chile al acusado de la matanza de una familia.",
  } as never);
  addStory(news, 6, "2026-09-02", {
    ...arrest,
    crime: "trafico_drogas",
    summary: "Detienen a un hombre con marihuana al allanar su casa.",
  } as never);
  buildActs(news, PLACES);
  const { act } = await get("/acts/5");
  expect([act.date, act.dated, act.moved]).toEqual([
    "2026-09-01",
    4,
    "2026-09-01",
  ]);
  const ids = async (query: string) =>
    (await get(`/acts?${query}`)).acts.map((a: any) => a.id).sort();
  expect(await ids("from=2026-09-01&to=2026-09-30&todo=1")).toEqual([6]);
  expect(await ids("from=2026-09-01&moved=1&todo=1")).toEqual([5]);
  expect(await ids("todo=1")).toContain(5);
});

test("the model joins no crimes of different years, nor two cases when in doubt", async () => {
  const { news, get } = site();
  const day = "2026-03-06";
  const about = "por el ataque armado contra una vivienda en Río Seco";
  addStory(news, 5, day, {
    outcome: "condena",
    happened: "2020-03",
    news: "paso",
    summary: `Condenan al cabecilla ${about} de hace años.`,
  });
  // The words make one case of these two.
  const summary = `Detienen a un sospechoso ${about} de El Porvenir.`;
  addStory(news, 6, day, { outcome: "captura", summary });
  addStory(news, 7, day, { outcome: "captura", summary });
  buildActs(news, PLACES);
  expect((await get("/acts/7")).act).toMatchObject({ id: 6, stories: 2 });
  news.exec("UPDATE act_members SET asked = 0 WHERE incident_id = 6");
  await new CrimeMatcher(news, async (questions) =>
    questions.map(({ noticia: { id } }) => ({
      ...verdict(id, id > 4 ? 1 : null),
      seguro: id === 5,
    })),
  ).round();
  expect((await get("/acts/5")).act).toMatchObject({ id: 5, stories: 1 });
  expect((await get("/acts/6")).act).toMatchObject({ id: 6, stories: 2 });
  expect((await get("/acts/1")).act).toMatchObject({ id: 1, stories: 2 });
});

test("cases a story tells apart are one when the model is sure, a round-up's are not asked", async () => {
  const { news, app, get } = site();
  const told = {
    crime: "secuestro",
    date: "2026-03-02",
    district: "El Porvenir",
    summary: "Se llevaron a un empresario tras matar a sus acompañantes.",
  } as const;
  for (const id of [5, 6]) addStory(news, id, "2026-03-03", told);
  buildActs(news, PLACES);
  // Story 5 also tells the attack of case 1, and story 1 a crime no other tells.
  const tellToo = (id: number, story: number, act: number | null) => {
    news.exec(`INSERT INTO incidents SELECT ${id}, ${story}, crime, outcome, date,
      department, province, district, summary, method, weapon, target, spot,
      people, happened, evidence, news FROM incidents WHERE id = 1`);
    if (act)
      news.exec(
        `INSERT INTO act_members (incident_id, act_id, ubigeo) VALUES (${id}, ${act}, '130102')`,
      );
  };
  tellToo(8, 5, 1);
  tellToo(9, 1, null);
  buildActs(news, PLACES);

  const asked: Pair[] = [];
  let seguro = false;
  const matcher = new PairMatcher(news, SPLIT, async (pairs) => {
    asked.push(...pairs);
    return pairs.map(({ id }) => ({ id, por_que: "", mismo: true, seguro }));
  });
  expect(await matcher.round()).toBe(1);
  expect(asked.map(({ a, b }) => [a.delito, b.delito])).toEqual([
    ["homicidio", "secuestro"],
  ]);
  expect((await get("/acts/5")).act.id).toBe(5);
  expect(await matcher.round()).toBe(0);

  seguro = true;
  news.exec("DELETE FROM act_pairs");
  expect(await matcher.round()).toBe(1);
  expect((await get("/acts/5")).act).toMatchObject({ id: 1, stories: 4 });

  // Nine more such pairs take two calls at once, and every one is counted.
  for (let n = 0; n < 9; n += 1) {
    const [a, b] = [20 + 2 * n, 21 + 2 * n];
    const day = `2025-${String(n + 1).padStart(2, "0")}-10`;
    addStory(news, a, day, { ...told, date: day, summary: `Rapto ${a}.` });
    addStory(news, b, day, { date: day, summary: `Muerte ${b}.` });
    buildActs(news, PLACES);
    const actOf = (id: number) =>
      (
        news
          .query("SELECT act_id a FROM act_members WHERE incident_id = ?")
          .get(id) as { a: number }
      ).a;
    const [x, y] = [actOf(a), actOf(b)];
    addStory(news, 60 + n, day, { date: day, summary: `Balance ${n}.` });
    tellToo(80 + n, 60 + n, y);
    news.exec(
      `INSERT INTO act_members (incident_id, act_id, ubigeo) VALUES (${60 + n}, ${x}, '1301')`,
    );
  }
  buildActs(news, PLACES);
  seguro = false;
  expect(await matcher.round()).toBe(9);

  // An analyst who parts them again has the last word.
  const parted = await app.request("/api/v1/acts/1/take-out", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ incidents: [5, 6] }),
  });
  expect(parted.status).toBe(200);
  expect(await matcher.round()).toBe(0);
});

test("two cases of one district and nearly one day are compared once", async () => {
  const { news } = site();
  const at = { province: "Trujillo", district: "El Porvenir" } as const;
  const add = (id: number, day: string, story: Partial<Incident>) =>
    addStory(news, id, day, { ...at, date: day, ...story });
  add(5, "2025-05-10", {
    summary: "Hieren al chofer de un bus en la avenida.",
  });
  add(6, "2025-05-12", {
    crime: "robo",
    summary: "Fallece trabajador del volante tras balacera.",
  });
  // Too late, another district, and a crime with no scene of its own.
  add(7, "2025-05-16", { summary: "Un vendedor muere frente al mercado." });
  add(8, "2025-05-11", { district: "Trujillo", summary: "Matan a un sastre." });
  add(9, "2025-05-11", { crime: "lavado", summary: "Allanan una notaría." });
  buildActs(news, PLACES);

  const asked: string[][] = [];
  let answers: boolean[] = [];
  const matcher = new PairMatcher(news, NEAR, async (pairs) => {
    asked.push(...pairs.map(({ a, b }) => [a.resumen, b.resumen]));
    const mismo = answers.shift()!;
    return pairs.map(({ id }) => ({ id, por_que: "", mismo, seguro: true }));
  });
  const acts = () =>
    news
      .query(
        "SELECT count(DISTINCT act_id) n FROM act_members WHERE incident_id IN (5, 6)",
      )
      .get();
  const pair = [
    "Hieren al chofer de un bus en la avenida.",
    "Fallece trabajador del volante tras balacera.",
  ];

  // A match is asked again alone, and a sure "different" there keeps them apart.
  answers = [true, false];
  expect(await matcher.round()).toBe(1);
  expect(asked).toEqual([pair, pair]);
  expect(acts()).toEqual({ n: 2 });
  expect(await matcher.round()).toBe(0);

  news.exec("DELETE FROM act_pairs");
  answers = [true, true];
  expect(await matcher.round()).toBe(1);
  expect(acts()).toEqual({ n: 1 });
  expect(await matcher.round()).toBe(0);
});

test("two close killings are one only when the model is sure twice, even if a story tells both", async () => {
  const { news } = site();
  const at = { province: "Trujillo", district: "El Porvenir" } as const;
  const add = (id: number, day: string, story: Partial<Incident>) =>
    addStory(news, id, day, { ...at, date: day, ...story });
  add(5, "2025-05-10", { summary: "Balean al chofer de un bus en su ruta." });
  add(6, "2025-05-14", { summary: "Fallece trabajador del volante." });
  add(7, "2025-05-15", { summary: "Un vendedor muere frente al mercado." });
  add(8, "2025-05-11", { crime: "robo", summary: "Asaltan una botica." });
  // The story of case 6 tells the attack of case 5 too.
  news.exec(`INSERT INTO incidents SELECT 9, 6, crime, outcome, date,
    department, province, district, summary, method, weapon, target, spot,
    people, happened, evidence, news FROM incidents WHERE id = 5`);
  buildActs(news, PLACES);
  news.exec("UPDATE act_members SET act_id = 5 WHERE incident_id = 9");
  buildActs(news, PLACES);

  let asked: string[][] = [];
  let sure: boolean[] = [];
  const matcher = new PairMatcher(news, ATTACKS_NEAR, async (pairs) => {
    asked.push(...pairs.map(({ a, b }) => [a.resumen, b.resumen]));
    const seguro = sure.shift()!;
    return pairs.map(({ id, a }) => ({
      id,
      por_que: "",
      mismo: a.resumen.includes("chofer"),
      seguro,
    }));
  });
  const cases = () =>
    news
      .query(
        "SELECT act_id FROM act_members WHERE incident_id IN (5, 6, 7) ORDER BY incident_id",
      )
      .values()
      .flat();
  const driver = [
    "Balean al chofer de un bus en su ruta.",
    "Fallece trabajador del volante.",
  ];
  const others = [
    "Fallece trabajador del volante.",
    "Un vendedor muere frente al mercado.",
  ];

  sure = [true, false];
  expect(await matcher.round()).toBe(2);
  expect(asked).toEqual([others, driver, driver]);
  expect(cases()).toEqual([5, 6, 8]);
  expect(await matcher.round()).toBe(0);

  // No other step asks a cheaper model about them.
  news.exec("DELETE FROM act_pairs");
  for (const kind of [NEAR, SPLIT]) {
    const pairs: Pair[] = [];
    await new PairMatcher(news, kind, async (some) => {
      pairs.push(...some);
      return [];
    }).round();
    expect(
      pairs.filter(({ a, b }) => a.delito === b.delito).map(({ a }) => a),
    ).toEqual([]);
  }

  asked = [];
  sure = [true, true];
  expect(await matcher.round()).toBe(2);
  expect(cases()).toEqual([5, 5, 8]);
});

test("an extortion attack is compared with the close attacks on its kind of target", async () => {
  const { news } = site();
  const at = { province: "Trujillo", district: "El Porvenir" } as const;
  const add = (id: number, day: string, story: Partial<Incident>) =>
    addStory(news, id, day, { ...at, date: day, ...story });
  add(5, "2025-05-10", {
    crime: "extorsion",
    target: "comercio",
    summary: "Detonan dinamita en una ferretería.",
  });
  add(6, "2025-05-11", {
    crime: "ataque_armado",
    target: "comercio",
    summary: "Explosivo daña el local Marilú.",
  });
  // Another kind of target, and an arrest instead of an attack.
  add(7, "2025-05-11", {
    crime: "extorsion",
    target: "transporte",
    summary: "Balean un bus vacío.",
  });
  add(8, "2025-05-11", {
    crime: "extorsion",
    outcome: "captura",
    target: "comercio",
    summary: "Capturan a dos cobradores de cupos.",
  });
  buildActs(news, PLACES);

  const askedOf = async (kind: typeof NEAR) => {
    const pairs: string[][] = [];
    await new PairMatcher(news, kind, async (some) => {
      pairs.push(...some.map(({ a, b }) => [a.resumen, b.resumen]));
      return [];
    }).round();
    return pairs;
  };
  const twoTellings = [
    "Detonan dinamita en una ferretería.",
    "Explosivo daña el local Marilú.",
  ];

  expect(await askedOf(ATTACKS_NEAR)).toEqual([twoTellings]);
  expect(await askedOf(NEAR)).not.toContainEqual(twoTellings);
});

test("a killing recalled without its day joins the first case of its victim", async () => {
  const { news } = site();
  const at = { province: "Trujillo", district: "El Porvenir" } as const;
  addStory(news, 5, "2025-05-10", {
    ...at,
    date: "2025-05-10",
    summary: "Balean a un hombre en la avenida Sánchez Carrión.",
  });
  addStory(news, 6, "2025-05-20", {
    ...at,
    date: "2025-05-20",
    summary: "Hallan sin vida a una persona cerca del mercado.",
  });
  addStory(news, 7, "2025-11-03", {
    ...at,
    outcome: "captura",
    news: "paso",
    happened: "2025-05",
    summary: "Cae el presunto autor del crimen de un mototaxista.",
  });
  buildActs(news, PLACES);
  // The victim of case 6 is much older than the one the late story recalls.
  news.exec(`INSERT INTO victims VALUES (5, 'muerto', 'hombre', 34, NULL),
    (6, 'muerto', 'hombre', 61, NULL), (7, 'muerto', NULL, 35, 'mototaxista')`);

  const asked: string[][] = [];
  let sure: boolean[] = [];
  const matcher = new PairMatcher(news, RECALLED, async (pairs) => {
    asked.push(...pairs.map(({ a, b }) => [a.resumen, b.resumen]));
    const seguro = sure.shift()!;
    return pairs.map(({ id }) => ({ id, por_que: "", mismo: true, seguro }));
  });
  const cases = () =>
    news
      .query(
        "SELECT act_id FROM act_members WHERE incident_id > 4 ORDER BY incident_id",
      )
      .values()
      .flat();
  const pair = [
    "Balean a un hombre en la avenida Sánchez Carrión.",
    "Cae el presunto autor del crimen de un mototaxista.",
  ];

  // A doubt about the pair seen alone is enough to keep them apart.
  sure = [true, false];
  expect(await matcher.round()).toBe(1);
  expect(asked).toEqual([pair, pair]);
  expect(cases()).toEqual([5, 6, 7]);
  expect(await matcher.round()).toBe(0);

  news.exec("DELETE FROM act_pairs");
  sure = [true, true];
  expect(await matcher.round()).toBe(1);
  expect(cases()).toEqual([5, 6, 5]);
});

test("a massacre told again with another date joins the first case of it", async () => {
  const { news } = site();
  const at = { province: "Trujillo", district: "El Porvenir" } as const;
  const told: [id: number, day: string, dead: number, summary: string][] = [
    [5, "2025-04-26", 10, "Asesinan a trece vigilantes en un socavón."],
    [6, "2025-05-04", 10, "Hallan los cuerpos de los mineros secuestrados."],
    [7, "2025-04-25", 5, "Un choque entre parqueros deja cinco fallecidos."],
  ];
  for (const [id, date, , summary] of told)
    addStory(news, id, date, { ...at, date, summary });
  buildActs(news, PLACES);
  const kill = news.query(
    "INSERT INTO victims VALUES (?, 'muerto', 'hombre', NULL, 'minero')",
  );
  for (const [id, , dead] of told) for (let n = 0; n < dead; n++) kill.run(id);

  const matcher = new PairMatcher(news, MASSACRES, async (pairs) =>
    pairs.map(({ id }) => ({ id, por_que: "", mismo: true, seguro: true })),
  );
  while (await matcher.round());

  // The clash with fewer dead is never asked about, so it stands alone.
  const cases = news
    .query(
      "SELECT act_id FROM act_members WHERE incident_id > 4 ORDER BY incident_id",
    )
    .values()
    .flat();
  expect(cases).toEqual([5, 5, 7]);
});

test("an analyst's word on what is one case acts at once and outlives a new reading", async () => {
  const { news, app, get } = site();
  const post = async (path: string, body: object) => {
    const res = await app.request(`/api/v1${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return [res.status, ((await res.json()) as any).act];
  };
  const acts = async () =>
    (await get("/acts")).acts.map((a: any) => [a.id, a.stories]);
  // The case holds stories 1 and 2, and something must stay in it.
  for (const incidents of [[1, 2], [3]])
    expect((await post("/acts/1/take-out", { incidents }))[0]).toBe(422);
  // Its new number was never used before.
  expect(await post("/acts/1/take-out", { incidents: [2] })).toEqual([200, 5]);
  expect(await acts()).toEqual([
    [4, 1],
    [5, 1],
    [3, 1],
    [1, 1],
  ]);

  // Neither the model nor a new reading brings the two together.
  news.exec("UPDATE act_members SET asked = 0 WHERE incident_id = 2");
  await new CrimeMatcher(news, async (questions) =>
    questions.map(({ noticia: { id } }) => verdict(id, id === 2 ? 1 : null)),
  ).round();
  readAgain(news, 2);
  buildActs(news, PLACES);
  const { act, separated, sources } = await get("/acts/5");
  expect([act.id, sources[0].how]).toEqual([5, "analista"]);
  expect(separated.map((a: any) => a.id)).toEqual([1]);

  // The older number stays, and the other leads to it.
  expect(await post("/acts/5/join", { act: 1 })).toEqual([200, 1]);
  expect(await post("/acts/3/join", { act: 5 })).toEqual([200, 1]);
  expect((await post("/acts/3/join", { act: 1 }))[0]).toBe(422);
  expect((await get("/acts/5")).act).toMatchObject({ id: 1, stories: 3 });
  expect(await acts()).toEqual([
    [4, 1],
    [1, 3],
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

test("a case's outlets are counted once, and again when its stories change", () => {
  const { news } = site();
  const day = "2026-08-10";
  const counted = () =>
    news.query(
      "SELECT stories, outlets, voices FROM act_voices WHERE act_id = 5",
    );
  const tell = (id: number, outlet: string) => {
    addStory(news, id, day, { date: day, summary: "Granada en una pollería." });
    news.query("UPDATE articles SET outlet = ? WHERE id = ?").run(outlet, id);
    buildActs(news, PLACES);
  };

  tell(5, "Correo");
  expect(countVoices(news)).toBe(4);
  expect(counted().get()).toEqual({ stories: 1, outlets: 1, voices: 1 });
  expect(countVoices(news)).toBe(0);

  tell(6, "RPP");
  expect(countVoices(news)).toBe(1);
  expect(counted().get()).toEqual({ stories: 2, outlets: 2, voices: 2 });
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
  // Two outlets that print one text are one accuser.
  tell(12, "2026-05-01", "Correo", [by(x)]);
  tell(13, "2026-05-01", "RPP", [by(x)]);
  const agency = Array.from({ length: 60 }, (_, n) => `palabra${n}`).join(" ");
  news
    .query("UPDATE articles SET text = text || ' ' || ? WHERE id IN (12, 13)")
    .run(agency);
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
    ["uno", 3],
    ["oficial", 1],
    ["varios", 1],
  ]);
  const acts = async (filter: string) =>
    (await get(`/acts?group=${equis}&${filter}`)).acts.map((a: any) => a.id);
  expect(await acts(`with=rival-${ye}`)).toEqual([7]);
  expect(await acts("backing=varios")).toEqual([9]);
  expect(await acts("backing=uno")).toEqual([12, 7, 5]);

  // Los Ye is accused in one act, and only named or attacked in the others.
  const { total } = await get(`/acts/summary?group=${ye}&accused=1`);
  expect(total).toBe(1);
  expect((await get(`/acts/summary?group=${ye}`)).total).toBe(3);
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
    return questions.map((q) => verdict(q.noticia.id));
  });
  const waiting = () =>
    news.query("SELECT count(*) FROM act_members WHERE NOT asked").values()[0];
  await expect(matcher.round()).rejects.toThrow(OutOfQuota);
  expect(waiting()).not.toEqual([0]);
  spent = false;
  await matcher.round();
  expect(waiting()).toEqual([0]);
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
  expect(Object.keys(files)).toEqual(["casos.xlsx", "noticias/1.html"]);
  expect(files["noticias/1.html"]).toEqual(original);
  const book = unzipSync(files["casos.xlsx"]!);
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
    { ubigeo: "130102", acts: 72, recent: 12, crime: { name: "robo" } },
    { ubigeo: "130101", acts: 20, recent: 20, group: null },
  ]);
  expect(next.areas).toEqual([
    ["130102", 72],
    ["130101", 20],
  ]);
  expect(next.unplaced).toBe(4);
  // Nothing pointed at Trujillo before its rise.
  expect(next.check).toEqual({ found: 36, acts: 56, named: 1 });
  expect(next.districts).toBe(3);

  const viru = await get("/acts/next?crime=robo&place=1312");
  expect(viru).toEqual({
    places: [],
    areas: [],
    unplaced: 0,
    districts: 1,
    check: null,
  });
});

test("the patterns mark the hours when one trade is attacked more", async () => {
  const { news, get } = site();
  const addAct = news.query<{ id: number }, [string]>(
    `INSERT INTO acts (crime, outcome, date, dated, ubigeo, summary, stories)
     VALUES (?, 'ataque', '2026-05-01', 1, '130102', '', 1) RETURNING id`,
  );
  const attacks = (n: number, trade: string, shift: string, age: number) => {
    for (let i = 0; i < n; i++) {
      const { id } = addAct.get("homicidio")!;
      news
        .query("INSERT INTO scenes (act_id, stories, shift) VALUES (?, 1, ?)")
        .run(id, shift);
      news
        .query("INSERT INTO victims VALUES (?, 'muerto', 'hombre', ?, ?)")
        .run(id, age, trade);
    }
  };
  attacks(20, "chofer", "noche", 34);
  attacks(4, "chofer", "mañana", 35);
  attacks(20, "comerciante", "mañana", 60);
  addAct.get("homicidio");

  const query = "place=130102&todo=1&from=2026-05-01&to=2026-05-01";
  const all = await get(`/acts/patterns?${query}`);
  expect(all).toMatchObject({
    acts: 45,
    read: 44,
    shifts: [0, 24, 0, 20],
    dead: { people: 44, noSex: 0, noAge: 0 },
  });
  expect(all.trades).toEqual([
    {
      trade: "chofer",
      acts: 24,
      deadly: 24,
      shifts: [0, 4, 0, 20],
      marked: [false, false, false, true],
    },
    {
      trade: "comerciante",
      acts: 20,
      deadly: 20,
      shifts: [0, 20, 0, 0],
      marked: [false, true, false, false],
    },
  ]);
  expect(all.ages.map((a: any) => a.men)).toEqual([0, 0, 20, 4, 0, 20]);

  // A cell of the table opens the acts it counts.
  const cell = await get(`/acts/summary?${query}&trade=chofer&shift=noche`);
  expect(cell.total).toBe(20);
});

test("each count of motives, vehicles, attackers and demands opens its acts", async () => {
  const { news, get } = site();
  const addAct = news.query<{ id: number }, [string]>(
    `INSERT INTO acts (crime, outcome, date, dated, ubigeo, summary, stories)
     VALUES (?, 'ataque', '2026-05-01', 1, '130102', '', 1) RETURNING id`,
  );
  const attack = (
    crime: string,
    told: Record<string, string | number | null>,
  ) => {
    const { id } = addAct.get(crime)!;
    news.query("INSERT INTO scenes (act_id, stories) VALUES (?, 1)").run(id);
    const values = { act_id: id, stories: 1, ...told };
    const columns = Object.keys(values);
    news
      .query(
        `INSERT INTO attacks (${columns}) VALUES (${columns.map(() => "?")})`,
      )
      .run(...Object.values(values));
  };
  const demand = (amount: number, currency: string) =>
    attack("extorsion", {
      amount,
      currency,
      period: "unico",
      motive: "extorsion",
    });

  attack("homicidio", { motive: "venganza", vehicle: "moto", attackers: 2 });
  attack("sicariato", { motive: "venganza", vehicle: "moto", attackers: 5 });
  attack("homicidio", { motive: "extorsion", vehicle: "auto", attackers: 3 });
  attack("homicidio", {});
  // Judged another crime after it was read.
  attack("corrupcion", { motive: "extorsion", vehicle: "moto", attackers: 3 });
  // Waiting to be read again.
  attack("homicidio", { motive: "extorsion", vehicle: "moto", stories: null });
  for (const amount of [500, 1000, 2000, 90_000]) demand(amount, "soles");
  demand(7000, "dolares");
  // A ransom is no extortion.
  attack("secuestro", { amount: 1, currency: "soles", period: "unico" });

  const query = "todo=1&place=130102&from=2026-05-01&to=2026-05-01";
  const { attacks } = await get(`/acts/patterns?${query}`);
  expect(attacks).toEqual({
    read: 10,
    readForMotive: 5,
    motives: [
      ["venganza", 2],
      ["extorsion", 1],
    ],
    vehicles: [
      ["moto", 2],
      ["auto", 1],
    ],
    attackers: [
      ["2", 1],
      ["3", 2],
    ],
    demands: [{ period: "unico", acts: 4, quarters: [500, 1000, 2000] }],
  });

  const opened = async (filter: string) =>
    (await get(`/acts/summary?${query}&${filter}`)).total;
  expect(await opened("motive=extorsion")).toBe(1);
  expect(await opened("vehicle=moto")).toBe(2);
  expect(await opened("attackers=3")).toBe(2);
  expect(await opened("demand=unico")).toBe(4);
});

test("extortion with explosives is set beside extortion with shots", async () => {
  const { news, get } = site();
  const addAct = news.query<{ id: number }, [string, number, string]>(
    `INSERT INTO acts (crime, outcome, date, dated, ubigeo, summary, stories)
     VALUES ('extorsion', 'ataque', ?, ?, ?, '', 1) RETURNING id`,
  );
  const extort = (
    date: string,
    place: string,
    threats: string[],
    { shift = null as string | null, dated = 1 } = {},
  ) => {
    const { id } = addAct.get(date, dated, place)!;
    for (const threat of threats)
      news.query("INSERT INTO threats VALUES (?, ?)").run(id, threat);
    news
      .query("INSERT INTO scenes (act_id, stories, shift) VALUES (?, 1, ?)")
      .run(id, shift);
    return id;
  };

  extort("2025-06-30", "130102", ["explosivo", "nota"], { shift: "madrugada" });
  extort("2025-07-01", "150101", ["explosivo"], { shift: "noche" });
  extort("2025-07-02", "13", ["explosivo"]);
  const shot = extort("2025-07-03", "130101", ["disparos"], { shift: "tarde" });
  news
    .query("INSERT INTO victims VALUES (?, 'herido', 'hombre', 30, 'chofer')")
    .run(shot);
  // Both ways, neither, only the year, and before the news begins.
  extort("2025-07-04", "130101", ["explosivo", "disparos"]);
  extort("2025-07-04", "130101", ["llamada"]);
  extort("2025-01-01", "130101", ["disparos"], { dated: 3 });
  extort("2024-12-31", "130101", ["disparos"]);

  // The period on screen does not cut the comparison.
  const ways = await get("/acts/extortion?days=7");
  expect(ways.cases).toEqual([3, 1]);
  expect(ways.halves.slice(0, 2)).toEqual([
    { from: "2025-01-01", to: "2025-06-30", cases: [1, 0] },
    { from: "2025-07-01", to: "2025-12-31", cases: [2, 1] },
  ]);
  expect(ways.departments).toEqual([
    { place: "13", cases: [2, 1] },
    { place: "15", cases: [1, 0] },
  ]);
  const trait = (name: string) =>
    ways.traits.find((t: any) => t.trait === name);
  expect(trait("madrugada")).toMatchObject({ yes: [1, 0], known: [2, 1] });
  expect(trait("heridos_o_muertos")).toMatchObject({
    yes: [0, 1],
    known: [3, 1],
  });

  // A count opens the cases it holds.
  const opened = await get(
    "/acts/summary?crime=extorsion&way=explosivos&place=13&from=2025-01-01",
  );
  expect(opened.total).toBe(2);
});

test("the dead of a year are counted once by province", async () => {
  const { news, app, get } = site();
  const add = news.query(
    `INSERT INTO acts (crime, outcome, date, dated, ubigeo, summary, stories, people)
     VALUES (?, 'ataque', ?, ?, ?, '', 1, json_object('muertos', ?))`,
  );
  add.run("homicidio", "2025-02-01", 1, "130101", 1);
  add.run("sicariato", "2025-02-02", 1, "1301", 2);
  add.run("homicidio", "2025-02-03", 1, "13", 1);
  add.run("homicidio", "2025-02-03", 1, null, 1);
  // The same massacre, told again with another day.
  add.run("homicidio", "2025-04-26", 1, "131201", 13);
  add.run("homicidio", "2025-05-04", 1, "1312", 13);
  // Another year, no day, another crime, and the toll of many crimes.
  add.run("homicidio", "2024-02-01", 1, "130101", 1);
  add.run("homicidio", "2025-02-01", 3, "130101", 1);
  add.run("extorsion", "2025-02-01", 1, "130101", 1);
  add.run("homicidio", "2025-02-01", 1, "130101", 60);

  expect(await get("/acts/deaths?year=2025")).toEqual({
    deaths: [
      ["", 1],
      ["13", 1],
      ["1301", 3],
      ["1312", 13],
    ],
  });
  expect((await app.request("/api/v1/acts/deaths")).status).toBe(400);
});

test("a period is counted beside as many days just before it", async () => {
  const { news, get } = site();
  // A date after the story came out is the reader's mistake.
  addStory(news, 5, "2026-03-01", { date: "2027-03-01", crime: "trata" });
  buildActs(news, PLACES);
  news.exec(
    `DELETE FROM readings;
     INSERT INTO readings (article_id, status, read_at) VALUES (1, 'read', ''), (2, 'unrelated', ''), (5, 'waiting', '');
     UPDATE act_members SET asked = act_id = 1`,
  );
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
  expect(before.crimes.map(([crime]: any) => crime)).toContain("trata");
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
  addStory(news, 5, dayAgo(4), { date: dayAgo(4), crime: "trata" });
  addStory(news, 6, dayAgo(1), { date: dayAgo(4), crime: "secuestro" });
  buildActs(news, PLACES);
  const { before } = await get("/acts/summary?days=2");
  expect(before.crimes).toEqual([["trata", 1]]);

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
  describeAgain(news);
  expect(await names()).not.toContain(name);
  expect((await get("/acts/5")).sources[0].quotes).toEqual([]);

  write.run(`Firmaron la carta como “${name}”.`);
  describeAgain(news);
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

test("short forms join a group, and a faction stays apart under the group it is named after", async () => {
  const { news, get } = site();
  const names = [
    "Los Zorros",
    "Los Zorros",
    "Los Zorros",
    "Los Zorros de Moche",
    "Anti Zorros",
    "La Nueva Generación de los Zorros",
    "Los Zorros NG",
    "La D.E.S.A.",
    "La DESA",
  ];
  names.forEach((name, i) =>
    addStory(news, 5 + i, `2026-06-0${i + 1}`, {
      crime: "robo",
      summary: `Caso ${i}`,
      groups: [{ name, role: "autor" }],
    }),
  );
  buildActs(news, PLACES);
  const { groups } = await get("/groups");
  const acts = (name: string) => groups.find((g: any) => g.name === name)?.acts;
  expect(acts("Los Zorros")).toBe(3);
  expect(acts("La DESA") ?? acts("La D.E.S.A.")).toBe(2);

  const zorros = groups.find((g: any) => g.name === "Los Zorros").id;
  const { members } = await get(`/groups/${zorros}`);
  expect(members.map((m: any) => m.acts)).toEqual([2, 1]);
  const moche = members.find((m: any) => m.name === "Los Zorros de Moche");
  expect((await get(`/groups/${moche.id}`)).heads).toEqual([
    { id: zorros, name: "Los Zorros", acts: 3 },
  ]);
  const found = async (query: string) =>
    (await get(`/acts?group=${zorros}${query}`)).acts.length;
  expect(await found("")).toBe(3);
  expect(await found("&family=1")).toBe(6);
});

test("a nickname that more bands carry than acts tell of it ties none together", async () => {
  const { news, get } = site();
  const names = [
    "Los Malditos",
    "Los Malditos",
    "Los Malditos de Ate",
    "Los Malditos de Virú",
    "Los Malditos de Ica",
  ];
  names.forEach((name, i) =>
    addStory(news, 5 + i, `2026-06-0${i + 1}`, {
      crime: "robo",
      summary: `Caso ${i}`,
      groups: [{ name, role: "autor" }],
    }),
  );
  buildActs(news, PLACES);
  const { groups } = await get("/groups");
  const { id } = groups.find((g: any) => g.name === "Los Malditos");
  expect((await get(`/groups/${id}`)).members).toEqual([]);
});

test("a group is new when no earlier act names it, and a new outlet makes none grow", async () => {
  const { news, get } = site();
  const DAY = 86_400_000;
  const tell = (name: string, daysAgo: number, outlet = "Diario") => {
    const id = news
      .query<{ n: number }, []>("SELECT max(id) + 1 n FROM articles")
      .get()!.n;
    const day = new Date(Date.now() - daysAgo * DAY).toISOString().slice(0, 10);
    addStory(news, id, day, {
      date: day,
      crime: "robo",
      summary: `Caso ${id}`,
      groups: [{ name, role: "autor" }],
    });
    news.query("UPDATE articles SET outlet = ? WHERE id = ?").run(outlet, id);
  };
  for (const daysAgo of [3, 9, 40, 46]) tell("Los Zorros", daysAgo);
  for (const daysAgo of [5, 12]) tell("Los Zorros de Moche", daysAgo);
  tell("Los Búhos", 7);
  for (const daysAgo of [38, 50]) tell("Los Cóndores", daysAgo);
  // The outlet was not read a month ago, so its acts show no trend.
  for (const daysAgo of [4, 8, 14]) tell("Los Zorros", daysAgo, "Recién");
  buildActs(news, PLACES);

  const trends = await get("/groups/trends?days=30");
  expect(trends.uneven).toEqual(["Recién"]);
  expect(
    trends.fresh.map((g: any) => [
      g.name,
      g.acts,
      g.from.map((f: any) => f.name),
    ]),
  ).toEqual([["Los Zorros de Moche", 2, ["Los Zorros"]]]);
  expect(
    trends.active.map((g: any) => [g.name, g.before, g.now, g.family]),
  ).toEqual([["Los Zorros", 2, 2, { before: 2, now: 4 }]]);
  const [moche] = trends.fresh;
  expect(moche.crimes).toEqual([["robo", 2]]);
  expect(moche.backing).toEqual({ oficial: 0, varios: 0, uno: 2 });
  expect(moche.sources).toHaveLength(1);
  // The day it was first named, not the first day of the period.
  expect(trends.active[0].first < trends.before.to).toBe(true);
  expect(await get("/groups/trends?from=2030-01-01&days=x")).toEqual({
    error: "invalid_period",
  });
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
