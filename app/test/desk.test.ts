import type { Database } from "bun:sqlite";
import { expect, test } from "bun:test";

import { createApp } from "../src/api.ts";
import { buildActs } from "../src/news/acts.ts";
import { putTogether } from "../src/news/cases.ts";
import { Places } from "../src/news/places.ts";
import { accountsDb, newsDb, pageStore, testConfig } from "./helpers.ts";

const PLACES = new Places([
  {
    ubigeo: "130101",
    nombre: "Trujillo",
    provincia: "Trujillo",
    departamento: "La Libertad",
  },
  {
    ubigeo: "150101",
    nombre: "Lima",
    provincia: "Lima",
    departamento: "Lima",
  },
]);

const at = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toISOString();

type Story = {
  crime: string;
  outcome?: string;
  weapon?: string;
  city?: "Trujillo" | "Lima";
  summary: string;
  /** Days ago that it came out, and that the reader first read it. */
  published: number;
  read: number;
  /** Days ago that the crime happened, when not the day it came out. */
  happened?: number;
};

function tell(news: Database, id: number, s: Story) {
  const day = at(s.published).slice(0, 10);
  const city = s.city ?? "Trujillo";
  news
    .query(
      "INSERT INTO articles (id, url, outlet, title, published, text, status) VALUES (?, ?, 'Diario', ?, ?, ?, 'stored')",
    )
    .run(id, `https://diario.test/${id}`, `Nota ${id}`, day, s.summary);
  news
    .query(
      `INSERT INTO incidents (id, article_id, crime, outcome, date, department, province, district, summary, weapon)
       VALUES (?1, ?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7, ?8)`,
    )
    .run(
      id,
      s.crime,
      s.outcome ?? "ataque",
      at(s.happened ?? s.published).slice(0, 10),
      city === "Lima" ? "Lima" : "La Libertad",
      city,
      s.summary,
      s.weapon ?? null,
    );
  news
    .query(
      "INSERT INTO readings (article_id, status, read_at, first_read, version) VALUES (?1, 'read', ?2, ?2, 1)",
    )
    .run(id, at(s.read));
}

function site(stories: Story[]) {
  const news = newsDb();
  stories.forEach((s, n) => tell(news, n + 1, s));
  buildActs(news, PLACES);
  const app = createApp(accountsDb(), news, pageStore(), testConfig());
  const ask = async (path: string, method = "GET", body?: object) =>
    (
      await app.request(`/api/v1${path}`, {
        method,
        body: body && JSON.stringify(body),
      })
    ).json() as Promise<any>;
  /** The summaries of the cases under each search. */
  const fresh = async () =>
    ((await ask("/desk/new")).searches as any[]).map((s) => [
      s.query,
      s.cases.map((c: any) => c.act.summary),
    ]);
  return { news, ask, fresh };
}

const EXTORTION: Story = {
  crime: "extorsion",
  summary: "Exigen cupos a una empresa de buses.",
  published: 1,
  read: 1,
};
const LIMA_KIDNAP: Story = {
  crime: "secuestro",
  city: "Lima",
  summary: "Secuestran a un empresario en su cochera.",
  published: 1,
  read: 1,
};
const PHONE_THEFT: Story = {
  crime: "robo",
  summary: "Arrebatan un celular a una escolar.",
  published: 1,
  read: 1,
};

test("the main view leaves out what no gang does, and a filter finds it", async () => {
  const { ask } = site([
    EXTORTION,
    PHONE_THEFT,
    {
      ...PHONE_THEFT,
      summary: "Asaltan un grifo a balazos.",
      weapon: "pistola",
      published: 3,
    },
  ]);
  const list = async (query: string) =>
    (await ask(`/acts${query}`)).acts.map((a: any) => a.summary).sort();
  expect(await list("")).toEqual([
    "Asaltan un grifo a balazos.",
    EXTORTION.summary,
  ]);
  expect(await list("?todo=1")).toHaveLength(3);
  expect(await list("?crime=robo")).toHaveLength(2);
  const summary = await ask("/acts/summary");
  expect([summary.total, summary.all]).toEqual([2, 3]);
  // The count beside a crime is what choosing it shows.
  expect(summary.crimes).toContainEqual(["robo", 2]);
});

test("each followed search tells its new cases, until they are marked as seen", async () => {
  const { ask, fresh } = site([
    EXTORTION,
    LIMA_KIDNAP,
    PHONE_THEFT,
    {
      ...EXTORTION,
      summary: "Queman el taller de un mecánico extorsionado.",
      published: 300,
    },
  ]);
  // Nothing followed: the whole country, without theft or old history.
  expect(await fresh()).toEqual([
    ["", [LIMA_KIDNAP.summary, EXTORTION.summary]],
  ]);

  await ask("/desk/follow", "POST", {
    query: { crime: "extorsion", days: "7" },
  });
  await ask("/desk/follow", "POST", { query: { place: "13" } });
  const { follows } = await ask("/desk/follow", "POST", {
    query: { place: "15" },
  });
  expect(follows).toEqual(["crime=extorsion", "place=13", "place=15"]);
  expect(await fresh()).toEqual([
    ["crime=extorsion", [EXTORTION.summary]],
    ["place=13", []],
    ["place=15", [LIMA_KIDNAP.summary]],
    ["", []],
  ]);

  await ask("/desk/unfollow", "POST", { query: { place: "13" } });
  const { until } = await ask("/desk/new");
  await ask("/desk/seen", "POST", { until });
  expect(await fresh()).toEqual([
    ["crime=extorsion", []],
    ["place=15", []],
    ["", []],
  ]);
});

test("the area on screen comes after what is followed, without its cases", async () => {
  const { ask } = site([EXTORTION, LIMA_KIDNAP]);
  await ask("/desk/follow", "POST", { query: { crime: "extorsion" } });
  const { searches } = await ask("/desk/new?place=13,15");
  expect(
    searches.map((s: any) => s.cases.map((c: any) => c.act.summary)),
  ).toEqual([[EXTORTION.summary], [LIMA_KIDNAP.summary]]);
});

test("a known case comes back with the step that is new, and not when it is read again", async () => {
  const { news, ask } = site([
    { ...EXTORTION, published: 20, read: 20 },
    {
      ...EXTORTION,
      outcome: "captura",
      summary: "Capturan a dos por los cupos a una empresa de buses.",
    },
    { ...LIMA_KIDNAP, published: 2, read: 20 },
  ]);
  putTogether(news, 1, 2);
  buildActs(news, PLACES);
  const { searches } = await ask("/desk/new");
  expect(searches[0].cases).toHaveLength(1);
  const [{ act, steps }] = searches[0].cases;
  expect(act.id).toBe(1);
  expect(steps.map((s: any) => s.outcome)).toEqual(["captura"]);
});

test("a followed case tells its news, also after it joins another", async () => {
  const { news, ask, fresh } = site([
    EXTORTION,
    LIMA_KIDNAP,
    PHONE_THEFT,
    { ...PHONE_THEFT, city: "Lima", summary: "Roban en una farmacia." },
  ]);
  const { follows } = await ask("/desk/follow", "POST", {
    query: { hechos: "4", days: "7" },
  });
  expect(follows).toEqual(["hechos=4"]);
  // The whole country leaves theft out, and a chosen case does not.
  expect(await fresh()).toEqual([
    ["hechos=4", ["Roban en una farmacia."]],
    ["", [LIMA_KIDNAP.summary, EXTORTION.summary]],
  ]);

  putTogether(news, 3, 4);
  const { searches } = await ask("/desk/new");
  expect(searches[0].cases.map((c: any) => c.act.id)).toEqual([3]);
});

test("an old crime back in the press comes after the new cases, however grave", async () => {
  const { ask } = site([{ ...LIMA_KIDNAP, happened: 400 }, EXTORTION]);
  const { searches } = await ask("/desk/new");
  expect(searches[0].cases.map((c: any) => [c.act.summary, c.old])).toEqual([
    [EXTORTION.summary, false],
    [LIMA_KIDNAP.summary, true],
  ]);
});

test("the cases chosen for a brief are told whole and follow a join", async () => {
  const { news, ask } = site([
    EXTORTION,
    LIMA_KIDNAP,
    PHONE_THEFT,
    { ...PHONE_THEFT, city: "Lima", summary: "Roban en una farmacia." },
  ]);
  await ask("/desk/picks", "PUT", { picks: [2, 3, 4] });
  putTogether(news, 3, 4);
  expect((await ask("/desk")).picks).toEqual([2, 3]);
  const { acts } = await ask("/acts/brief?hechos=2,4");
  expect(acts.map((a: any) => a.id)).toEqual([2, 3]);
});
