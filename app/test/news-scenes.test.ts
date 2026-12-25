import type { Database } from "bun:sqlite";
import { expect, test } from "bun:test";

import {
  type Scene,
  type SceneAsk,
  SceneReader,
  type Told,
} from "../src/news/scenes.ts";
import { newsDb } from "./helpers.ts";

const TEXT =
  "Un mototaxista de 34 años fue asesinado a las 9:40 p. m. en El Porvenir.";

/** An act and the one story that tells it. */
function addAct(db: Database, id: number, crime: string, date: string) {
  db.query(
    `INSERT INTO articles (id, outlet, url, published, title, text)
     VALUES (?, 'ejemplo', ?, ?, 'Ataque', ?)`,
  ).run(id, `https://ejemplo.pe/${id}`, date, TEXT);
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
  (scene: Scene): SceneAsk =>
  async (acts) =>
    acts.map(({ id }) => ({ ...scene, id }));

test("a scene keeps only the hour and ages its stories say", async () => {
  const db = newsDb();
  addAct(db, 1, "homicidio", "2026-03-02");
  await new SceneReader(db, answering(SCENE)).round();
  addAct(db, 2, "homicidio", "2026-03-03");
  await new SceneReader(
    db,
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
  const silent: SceneAsk = async (acts: Told[]) => {
    asked.push(acts.map((act) => act.id));
    return [];
  };
  const reader = new SceneReader(db, silent);

  for (let i = 0; i < 4; i++) expect(await reader.round()).toBe(0);
  expect(asked).toEqual([
    [3, 2],
    [3, 2],
    [3, 2],
  ]);
});
