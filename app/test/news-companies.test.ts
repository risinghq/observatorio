import type { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createApp } from "../src/api.ts";
import { type ActAsk, ActReader } from "../src/news/act-reader.ts";
import { dayAgo } from "../src/news/acts-query.ts";
import { attackedCompanies } from "../src/news/attacked-companies.ts";
import { type Attacked, COMPANIES } from "../src/news/companies.ts";
import { accountsDb, newsDb, pageStore, testConfig } from "./helpers.ts";

type Attack = {
  id: number;
  date: string;
  text: string;
  target?: string;
  ubigeo?: string;
  dated?: number;
};

/** An act of extortion and the one story that tells it. */
function addAttack(db: Database, attack: Attack) {
  const { id, date, text, target = "transporte" } = attack;
  const { ubigeo = "150101", dated = 1 } = attack;
  db.query(
    `INSERT INTO articles (id, outlet, url, published, title, text)
     VALUES (?, 'ejemplo', ?, ?, 'Ataque', ?)`,
  ).run(id, `https://ejemplo.pe/${id}`, date, text);
  db.query(
    `INSERT INTO incidents (id, article_id, crime, outcome, summary)
     VALUES (?1, ?1, 'extorsion', 'ataque', 'Un ataque.')`,
  ).run(id);
  db.query(
    `INSERT INTO acts (id, crime, outcome, date, dated, ubigeo, target, summary, stories)
     VALUES (?, 'extorsion', 'ataque', ?, ?, ?, ?, 'Un ataque.', 1)`,
  ).run(id, date, dated, ubigeo, target);
  db.query("INSERT INTO act_members (act_id, incident_id) VALUES (?1, ?1)").run(
    id,
  );
}

/** Answers each act with the names given for it. */
const naming =
  (names: Record<number, string[]>): ActAsk<Attacked> =>
  async (acts) =>
    acts.map(({ id }) => ({
      id,
      companies: names[id] ?? [],
      model: "example",
    }));

test("only attacks on transport are asked, and only names the story holds stay", async () => {
  const db = newsDb();
  const date = "2026-03-02";
  addAttack(db, {
    id: 1,
    date,
    text: "Balean un bus de la empresa Etusa S.A.",
  });
  addAttack(db, { id: 2, date, text: "Balean un bus de la ruta azul." });
  addAttack(db, {
    id: 3,
    date,
    text: "Balean la bodega Etusa.",
    target: "comercio",
  });
  addAttack(db, { id: 4, date, text: "Balean un bus de «Sol de Oro»." });

  const ask = naming({
    1: ["Etusa S.A.", "ETUSA"],
    2: ["Etusa"],
    3: ["Etusa"],
    4: ["Transportes Sol de Oro S.A."],
  });
  expect(await new ActReader(db, COMPANIES, ask).round()).toBe(3);

  expect(db.query("SELECT act_id, company FROM act_companies").all()).toEqual([
    { act_id: 1, company: "etusa" },
    { act_id: 4, company: "soloro" },
  ]);
});

test("a company hit lately is listed with its past, and its link opens as many acts", async () => {
  const db = newsDb();
  const attacks: [Attack, string[]][] = [
    [{ id: 1, date: dayAgo(3), text: "Atacan a Etusa." }, ["Etusa"]],
    [{ id: 2, date: dayAgo(9), text: "Atacan a ETUSA." }, ["ETUSA"]],
    [
      { id: 3, date: dayAgo(200), text: "Atacan a Etusa.", ubigeo: "130101" },
      ["Etusa"],
    ],
    [{ id: 4, date: dayAgo(200), text: "Atacan a Vipusa." }, ["Vipusa"]],
    [{ id: 5, date: dayAgo(1), text: "Atacan un bus." }, []],
    [{ id: 6, date: dayAgo(1), text: "Vipusa, el mes.", dated: 2 }, ["Vipusa"]],
  ];
  for (const [attack] of attacks) addAttack(db, attack);
  const names = Object.fromEntries(attacks.map(([a, given]) => [a.id, given]));
  await new ActReader(db, COMPANIES, naming(names)).round();
  db.exec(`
    INSERT INTO groups (id, key, name) VALUES (1, 'x', 'Los X'), (2, 'y', 'Los Y');
    INSERT INTO act_groups (act_id, group_id, role)
    VALUES (3, 1, 'presunto_autor'), (1, 2, 'mencionado');`);

  const pages = pageStore(
    join(mkdtempSync(join(tmpdir(), "companies-")), "pages.db"),
  );
  const app = createApp(accountsDb(), db, pages, testConfig());
  const get = async (path: string) =>
    (await app.request(`/api/v1${path}`)).json() as Promise<any>;

  const lately = await get("/companies?days=30");
  expect(lately).toMatchObject({ acts: 3, named: 2 });
  expect(lately.companies).toEqual([
    {
      name: "Etusa",
      recent: 2,
      total: 3,
      last: dayAgo(3),
      place: "150101",
      groups: [{ id: 1, name: "Los X", acts: 1 }],
    },
  ]);

  const listed = await get(`/acts?company=Etusa&from=${lately.since}`);
  expect(listed.acts.map((act: { id: number }) => act.id)).toEqual([1, 2, 3]);
  expect((await get("/companies?days=30&place=13")).companies).toEqual([]);

  // A day counts once, and Trujillo is not in Lima or Callao.
  const text = "Atacan un bus.";
  addAttack(db, { id: 7, date: dayAgo(1), text, ubigeo: "070101" });
  addAttack(db, { id: 8, date: dayAgo(1), text, ubigeo: "150132" });
  addAttack(db, { id: 9, date: dayAgo(2), text, ubigeo: "150132" });
  addAttack(db, { id: 10, date: dayAgo(1), text, ubigeo: "070101" });
  expect((await get("/companies/districts")).districts).toEqual([
    "150101",
    "150132",
    "070101",
  ]);
});

test("a company hit before goes ahead of one whose acts may be one attack", async () => {
  const db = newsDb();
  const attacks: [Attack, string[]][] = [
    [{ id: 1, date: dayAgo(1), text: "Atacan a Vipusa." }, ["Vipusa"]],
    [{ id: 2, date: dayAgo(2), text: "Atacan a Vipusa." }, ["Vipusa"]],
    [{ id: 3, date: dayAgo(5), text: "Atacan a Vipusa." }, ["Vipusa"]],
    [{ id: 4, date: dayAgo(300), text: "Vipusa.", dated: 3 }, ["Vipusa"]],
    [{ id: 5, date: dayAgo(9), text: "Atacan a Etusa." }, ["Etusa"]],
    [{ id: 6, date: dayAgo(200), text: "Atacan a Etusa." }, ["Etusa"]],
  ];
  for (const [attack] of attacks) addAttack(db, attack);
  const names = Object.fromEntries(attacks.map(([a, given]) => [a.id, given]));
  await new ActReader(db, COMPANIES, naming(names)).round();

  const { companies } = attackedCompanies(db, {});
  expect(companies.map(({ name, recent }) => [name, recent])).toEqual([
    ["Etusa", 1],
    ["Vipusa", 3],
  ]);
});
