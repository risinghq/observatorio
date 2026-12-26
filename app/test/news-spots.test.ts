import { expect, test } from "bun:test";

import { ActReader } from "../src/news/act-reader.ts";
import { type Spot, SPOTS } from "../src/news/spots.ts";
import { newsDb } from "./helpers.ts";

const NOTHING: Spot = {
  street: null,
  cross: null,
  block: null,
  km: null,
  quarter: null,
  landmark: null,
  district: null,
  said: null,
};

/** What the database keeps of an answer about the one story given. */
async function kept(text: string, answer: Partial<Spot>, outcome = "ataque") {
  const db = newsDb();
  db.query(
    `INSERT INTO articles (id, outlet, url, published, title, text)
     VALUES (1, 'ejemplo', 'https://ejemplo.pe/1', '2026-03-02', 'Ataque', ?)`,
  ).run(text);
  db.query(
    `INSERT INTO acts (id, crime, outcome, date, dated, summary, stories)
     VALUES (1, 'homicidio', ?, '2026-03-02', 1, 'Un ataque.', 1)`,
  ).run(outcome);
  db.exec(`
    INSERT INTO incidents (id, article_id, crime, outcome, summary)
    VALUES (1, 1, 'homicidio', 'ataque', 'Un ataque.');
    INSERT INTO act_members (act_id, incident_id) VALUES (1, 1);`);

  await new ActReader(db, SPOTS, async (acts) =>
    acts.map(({ id }) => ({ ...NOTHING, ...answer, id, model: "example" })),
  ).round();
  return db
    .query("SELECT street, cross_street, block, quarter, said FROM spots")
    .get();
}

test("a place stays only when its story tells it", async () => {
  const text =
    "Fue en la cuadra 7 de la Av. Perú con el jirón Junín, urbanización Los Lirios.";
  const answer = {
    street: "avenida Perú",
    cross: "jirón Cusco",
    block: 7,
    quarter: "Los Lirios",
    said: "cuadra 7 de la Av. Perú",
  };

  expect(await kept(text, answer)).toEqual({
    street: "avenida Perú",
    cross_street: null,
    block: 7,
    quarter: "Los Lirios",
    said: "cuadra 7 de la Av. Perú",
  });
});

test("a house number is never kept, and a number that names a road is", async () => {
  const cases: [string, string][] = [
    ["jirón Los Pinos 345", "jirón Los Pinos"],
    ["calle Junín N° 12, segundo piso", "calle Junín"],
    ["sector Santa Rosa Mz. B Lote 4", "sector Santa Rosa"],
    ["la avenida 200", "la avenida 200"],
    ["altura del kilómetro 515", "altura del kilómetro 515"],
  ];

  for (const [said, expected] of cases)
    expect(await kept(`Ocurrió en ${said}.`, { said })).toMatchObject({
      said: expected,
    });
});

test("only an attack is asked where it happened", async () => {
  expect(await kept("En la calle Lima.", {}, "captura")).toBeNull();
});
