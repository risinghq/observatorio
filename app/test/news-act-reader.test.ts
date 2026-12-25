import type { Database } from "bun:sqlite";
import { expect, test } from "bun:test";

import {
  type ActAsk,
  ActReader,
  firstFree,
  type Told,
} from "../src/news/act-reader.ts";
import { type Attack, ATTACKS } from "../src/news/attacks.ts";
import { OutOfQuota } from "../src/news/incidents.ts";
import { type Scene, SCENES } from "../src/news/scenes.ts";
import { newsDb } from "./helpers.ts";

const TEXT =
  "Un mototaxista de 34 años fue asesinado a las 9:40 p. m. en El Porvenir.";

/** An act and the one story that tells it. */
function addAct(
  db: Database,
  id: number,
  crime: string,
  date: string,
  text = TEXT,
) {
  db.query(
    `INSERT INTO articles (id, outlet, url, published, title, text)
     VALUES (?, 'ejemplo', ?, ?, 'Ataque', ?)`,
  ).run(id, `https://ejemplo.pe/${id}`, date, text);
  db.query(
    `INSERT INTO incidents (id, article_id, crime, outcome, summary)
     VALUES (?1, ?1, ?2, 'ataque', 'Un ataque.')`,
  ).run(id, crime);
  db.query(
    `INSERT INTO acts (id, crime, outcome, date, dated, summary, stories)
     VALUES (?, ?, 'ataque', ?, 1, 'Un ataque.', 1)`,
  ).run(id, crime, date);
  db.query("INSERT INTO act_members (act_id, incident_id) VALUES (?1, ?1)").run(
    id,
  );
}

const SCENE: Scene = {
  when: "a las 9:40 p. m.",
  hour: 21,
  shift: "noche",
  setting: "vehiculo",
  doing: "trabajando",
  victims: [{ harm: "muerto", sex: "hombre", age: 34, trade: "mototaxista" }],
};
const answering =
  <Answer>(answer: Answer, model = "example"): ActAsk<Answer> =>
  async (acts) =>
    acts.map(({ id }) => ({ ...answer, id, model }));

test("a spent account passes the acts to the next, and its model is kept", async () => {
  const db = newsDb();
  addAct(db, 1, "homicidio", "2026-03-02");
  const spent: ActAsk<Scene> = async () => {
    throw new OutOfQuota("spent");
  };

  const allSpent = new ActReader(db, SCENES, firstFree([spent, spent]));
  await expect(allSpent.round()).rejects.toBeInstanceOf(OutOfQuota);
  const oneLeft = firstFree([spent, answering(SCENE, "second")]);
  expect(await new ActReader(db, SCENES, oneLeft).round()).toBe(1);

  expect(db.query("SELECT act_id, tries, model FROM scenes").all()).toEqual([
    { act_id: 1, tries: 1, model: "second" },
  ]);
});

test("a scene keeps only the hour and ages its stories say", async () => {
  const db = newsDb();
  addAct(db, 1, "homicidio", "2026-03-02");
  await new ActReader(db, SCENES, answering(SCENE)).round();
  addAct(db, 2, "homicidio", "2026-03-03");
  await new ActReader(
    db,
    SCENES,
    answering({
      ...SCENE,
      when: "de madrugada",
      hour: 3,
      victims: [{ ...SCENE.victims[0]!, age: 43 }],
    }),
  ).round();

  const rows = db
    .query(
      "SELECT scenes.act_id id, hour, shift, age, trade FROM scenes JOIN victims USING (act_id) ORDER BY id",
    )
    .all();
  expect(rows).toEqual([
    { id: 1, hour: 21, shift: "noche", age: 34, trade: "mototaxista" },
    { id: 2, hour: null, shift: null, age: null, trade: "mototaxista" },
  ]);
});

test("deaths are read first and an act without an answer is given up", async () => {
  const db = newsDb();
  addAct(db, 1, "robo", "2026-03-05");
  addAct(db, 2, "extorsion", "2026-03-04");
  addAct(db, 3, "sicariato", "2026-03-01");
  const asked: number[][] = [];
  const silent: ActAsk<Scene> = async (acts: Told[]) => {
    asked.push(acts.map((act) => act.id));
    return [];
  };
  const reader = new ActReader(db, SCENES, silent);

  for (let i = 0; i < 4; i++) expect(await reader.round()).toBe(0);
  expect(asked).toEqual([
    [3, 2],
    [3, 2],
    [3, 2],
  ]);
});

const TOLD_ATTACK =
  "Dos sujetos en moto balearon la tienda. Le exigían S/ 5.000 al mes. " +
  "Cayó un venezolano de 24 años. La Policía cree que fue por no pagar el cupo.";
const ATTACK: Attack = {
  amount: 5000,
  currency: "soles",
  period: "mensual",
  amountSaid: "exigían S/ 5.000 al mes",
  threats: ["disparos", "disparos"],
  attackers: 2,
  vehicle: "moto",
  vehicleSaid: "Dos sujetos en moto",
  suspects: [{ sex: "hombre", age: 24, nationality: "venezolana" }],
  relation: null,
  relationSaid: null,
  feminicide: false,
  motive: "extorsion",
  motiveSaid: "por no pagar el cupo",
};
const attackIn = (db: Database, act: number): Record<string, unknown> => ({
  ...db
    .query<object, [number]>(
      "SELECT amount, currency, period, attackers, vehicle, relation, feminicide, motive FROM attacks WHERE act_id = ?",
    )
    .get(act),
  threats: db.query("SELECT threat FROM threats WHERE act_id = ?").values(act),
  suspects: db
    .query("SELECT sex, age, nationality FROM suspects WHERE act_id = ?")
    .values(act),
});

test("an attack keeps what its story says", async () => {
  const db = newsDb();
  addAct(db, 1, "extorsion", "2026-03-02", TOLD_ATTACK);

  await new ActReader(db, ATTACKS, answering(ATTACK)).round();

  expect(attackIn(db, 1)).toEqual({
    amount: 5000,
    currency: "soles",
    period: "mensual",
    attackers: 2,
    vehicle: "moto",
    relation: null,
    feminicide: 0,
    motive: "extorsion",
    threats: [["disparos"]],
    suspects: [["hombre", 24, "venezolana"]],
  });
});

test("an attack loses what its story does not say", async () => {
  const db = newsDb();
  addAct(db, 1, "extorsion", "2026-03-02", TOLD_ATTACK);
  const invented: Attack = {
    ...ATTACK,
    amountSaid: "pedían 5 mil soles",
    vehicle: "auto",
    vehicleSaid: "huyeron en un auto",
    suspects: [{ sex: null, age: 42, nationality: "colombiana" }],
    relation: "expareja",
    relationSaid: "su expareja",
    feminicide: true,
    motive: "deuda",
    motiveSaid: null,
  };

  await new ActReader(db, ATTACKS, answering(invented)).round();

  expect(attackIn(db, 1)).toMatchObject({
    amount: null,
    currency: null,
    period: null,
    vehicle: null,
    relation: null,
    feminicide: 0,
    motive: null,
    suspects: [],
  });
});
