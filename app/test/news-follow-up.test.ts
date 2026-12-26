import type { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createApp } from "../src/api.ts";
import { dayAgo } from "../src/news/acts-query.ts";
import type { FollowUp } from "../src/news/follow-up.ts";
import { accountsDb, newsDb, pageStore, testConfig } from "./helpers.ts";

type Attack = {
  id: number;
  days: number;
  crime?: string;
  outcome?: string;
  target?: string | null;
  ubigeo?: string;
  dated?: number;
  company?: string;
  threats?: string[];
};

function addAttack(db: Database, attack: Attack) {
  const { id, days, crime = "extorsion", outcome = "ataque" } = attack;
  const { target = "transporte", ubigeo = "150101", dated = 1 } = attack;
  db.query(
    `INSERT INTO acts (id, crime, outcome, date, dated, ubigeo, target, summary, spot, stories)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'Atacan la bodega Rosita.', 'Jr. Lima 123', 1)`,
  ).run(id, crime, outcome, dayAgo(days), dated, ubigeo, target);

  if (attack.company)
    db.query(
      "INSERT INTO act_companies (act_id, company, name) VALUES (?, ?, ?)",
    ).run(id, attack.company.toLowerCase(), attack.company);
  for (const threat of attack.threats ?? [])
    db.query("INSERT INTO threats (act_id, threat) VALUES (?, ?)").run(
      id,
      threat,
    );
}

async function followUpOf(attacks: Attack[], query = ""): Promise<FollowUp> {
  const db = newsDb();
  for (const attack of attacks) addAttack(db, attack);
  const pages = pageStore(
    join(mkdtempSync(join(tmpdir(), "follow-up-")), "pages.db"),
  );
  const app = createApp(accountsDb(), db, pages, testConfig());

  return (await app.request(`/api/v1/follow-up${query}`)).json() as any;
}

test("victims come by the days that need care, and those with a sign first", async () => {
  const { victims } = await followUpOf([
    { id: 1, days: 4 },
    { id: 2, days: 5 },
    { id: 3, days: 14, threats: ["disparos", "nota"] },
    { id: 4, days: 15 },
    { id: 5, days: 31 },
  ]);

  expect(victims.map(({ act, care }) => [act, care.state])).toEqual([
    [3, "ahora"],
    [2, "ahora"],
    [1, "pronto"],
    [4, "despues"],
  ]);
  expect(victims[0]).toMatchObject({
    signs: ["nota"],
    care: { from: dayAgo(9), to: dayAgo(0) },
  });
});

test("a company is one victim, and only an attack days apart counts as an earlier one", async () => {
  const { victims } = await followUpOf([
    { id: 1, days: 6, company: "Etusa" },
    { id: 2, days: 8, company: "Etusa" },
    { id: 3, days: 200, company: "Etusa", ubigeo: "130101" },
    { id: 4, days: 7, company: "Vipusa" },
    { id: 5, days: 9, company: "Vipusa" },
  ]);

  expect(
    victims.map(({ act, company, earlier, signs }) => [
      act,
      company,
      earlier,
      signs,
    ]),
  ).toEqual([
    [1, "Etusa", 1, ["antes"]],
    [4, "Vipusa", 0, []],
  ]);
});

test("only victims of extortion and attacked businesses are listed, on a known day", async () => {
  const listed = await followUpOf(
    [
      { id: 1, days: 6, target: null },
      { id: 2, days: 6, crime: "homicidio", target: "comercio" },
      { id: 3, days: 6, crime: "homicidio", target: null },
      { id: 4, days: 6, crime: "robo", target: "comercio" },
      { id: 5, days: 6, outcome: "condena" },
      { id: 6, days: 6, dated: 2 },
      { id: 7, days: 6, ubigeo: "130101" },
    ],
    "?place=15",
  );

  expect(listed.victims.map(({ act }) => act)).toEqual([2, 1]);
});

test("an area can join two places, as Lima and Callao", async () => {
  const listed = await followUpOf(
    [
      { id: 1, days: 6, ubigeo: "150101" },
      { id: 2, days: 6, ubigeo: "070101" },
      { id: 3, days: 6, ubigeo: "130101" },
    ],
    "?place=1501,0701",
  );

  expect(listed.victims.map(({ act }) => act)).toEqual([2, 1]);
});

test("a shop is never named, nor told by its summary or street", async () => {
  const listed = await followUpOf([
    { id: 1, days: 6, target: "comercio", company: "Rosita" },
  ]);

  expect(listed.victims).toHaveLength(1);
  expect(JSON.stringify(listed)).not.toMatch(/Rosita|Jr\. Lima/);
});
