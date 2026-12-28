import { expect, test } from "bun:test";

import {
  IncidentReader,
  OutOfQuota,
  type Incident,
  type Reader,
} from "../src/news/incidents.ts";
import { NewsStore } from "../src/news/store.ts";

const PAD = " El caso sigue en curso.".repeat(12);
const incident: Incident = {
  crime: "extorsion",
  outcome: "captura",
  evidence: "a fines de febrero",
  happened: "2026-02",
  news: "paso",
  date: "2026-03-02",
  department: "La Libertad",
  province: "Trujillo",
  district: " ",
  summary: "Capturan a dos presuntos extorsionadores.",
  method: null,
  weapon: "granada",
  target: "transporte",
  spot: " ",
  groups: [{ name: "Los Ejemplos", role: "presunto_autor" }],
  people: { detenidos: 2 },
};

function corpus(read: Reader) {
  const { db } = new NewsStore(":memory:", "2026-01-01");
  const add = (id: number, title: string, text: string) =>
    db
      .query(
        "INSERT INTO articles (id, url, outlet, title, published, text, status) VALUES (?, ?, 'Diario', ?, '2026-03-03', ?, 'stored')",
      )
      .run(id, `https://diario.test/${id}`, title, text + PAD);
  add(
    1,
    "Capturan a dos",
    "Policía capturó a extorsionadores con una granada.",
  );
  add(2, "Gol de cámara", "El delantero sufrió un robo de balón.");
  add(3, "Balacera", "Sicarios atacaron a un transportista.");
  const reader = new IncidentReader(db, read);
  reader.sort();
  const status = () =>
    db
      .query<{ s: string }, []>(
        "SELECT article_id || ' ' || status || ' ' || tries s FROM readings ORDER BY article_id",
      )
      .all()
      .map((r) => r.s);
  return { db, reader, status, add };
}

test("one crime word is enough in the title but not in the text", () => {
  const { db, reader, status, add } = corpus(async () => []);
  add(4, "Puno: investigan posible feminicidio", "Vecinos hallaron el cuerpo.");
  reader.sort();
  expect(status()).toEqual([
    "1 waiting 0",
    "2 unrelated 0",
    "3 waiting 0",
    "4 waiting 0",
  ]);

  // As the older filter left it.
  db.query(
    "UPDATE readings SET status = 'unrelated' WHERE article_id = 4",
  ).run();
  expect(reader.requeueLeftOut()).toBe(1);
  expect(status()).toContain("4 waiting 0");
  expect(status()).toContain("2 unrelated 0");
});

test("one crime word is enough in the text of a Facebook post", () => {
  const { db, reader, status, add } = corpus(async () => []);
  add(4, "Tragedia en Motupe", "Un ingeniero fue atacado por sicarios.");
  db.query("UPDATE articles SET url = ? WHERE id = 4").run(
    "https://www.facebook.com/100000000000001/posts/4",
  );
  reader.sort();
  expect(status()).toContain("4 waiting 0");
});

test.each([
  ["Cae s1cario en Pucallpa", "waiting"],
  ["Investigan as3sin4t0", "waiting"],
  ["Dos s¡car¡os heridos", "waiting"],
  ["𝗥𝗢𝗕𝗢 en el mercado", "waiting"],
  ["¡Robo! Vecinos alertan", "waiting"],
  ["Suben a 1500 los inscritos", "unrelated"],
  ["Hallan sin vida a joven en Huancayo", "waiting"],
  ["Apuñalan a cambista en Juliaca", "waiting"],
  ["Empresario se quitó la vida", "unrelated"],
])("the title says whether a story tells a crime: %s", (title, sorted) => {
  const { reader, status, add } = corpus(async () => []);
  add(4, title, "Vecinos dieron aviso.");
  reader.sort();
  expect(status()).toContain(`4 ${sorted} 0`);
});

test("crime stories become incidents, and a skipped story is asked again", async () => {
  const asked: number[][] = [];
  const { db, reader, status } = corpus(async (notes) => {
    asked.push(notes.map((n) => n.id));
    return [{ id: 1, incidents: [incident] }];
  });
  expect(await reader.readNotes(reader.take(new Set()))).toBe(1);
  expect(status()).toEqual(["1 read 0", "2 unrelated 0", "3 waiting 1"]);
  expect(
    db
      .query(
        "SELECT article_id, crime, happened, evidence, news, date, province, district, people, name, role FROM incidents JOIN incident_groups ON incident_id = id",
      )
      .all(),
  ).toEqual([
    {
      article_id: 1,
      crime: "extorsion",
      happened: "2026-02",
      evidence: "a fines de febrero",
      news: "paso",
      date: "2026-03-02",
      province: "Trujillo",
      district: null,
      people: '{"detenidos":2}',
      name: "Los Ejemplos",
      role: "presunto_autor",
    },
  ]);
  await reader.readNotes(reader.take(new Set()));
  await reader.readNotes(reader.take(new Set()));
  expect(asked).toEqual([[1, 3], [3], [3]]);
  expect(status()[2]).toBe("3 failed 3");
});

test("a story published before the first day stays waiting", () => {
  const { db } = corpus(async () => []);
  const taken = (since: string) =>
    new IncidentReader(db, async () => [], { since })
      .take(new Set())
      .notes.map((n) => n.id);
  expect(taken("2026-03-04")).toEqual([]);
  expect(taken("2026-03-03")).toEqual([1, 3]);
});

test("a person's name leaves the summary, and a street or gang that has it stays", async () => {
  const { db, reader } = corpus(async () => [
    {
      id: 1,
      incidents: [
        {
          ...incident,
          summary:
            "Atacaron a Ana Prueba Ficticia en la avenida Ana Prueba; cayó alias 'Muestra'.",
          method: "Los Ejemplos de Juan Modelo llamaron a la víctima.",
          groups: [
            { name: "Los Ejemplos de Juan Modelo", role: "presunto_autor" },
          ],
        },
      ],
    },
  ]);
  db.exec(
    "UPDATE articles SET text = text || ' La empresaria Ana Lucía Prueba Ficticia (41) denunció.' WHERE id = 1",
  );
  await reader.readNotes(reader.take(new Set()));
  const written = () =>
    db.query("SELECT summary, method FROM incidents").all()[0];
  const clean = {
    summary:
      "Atacaron a [nombre omitido] en la avenida Ana Prueba; cayó alias [nombre omitido].",
    method: "Los Ejemplos de Juan Modelo llamaron a la víctima.",
  };
  expect(written()).toEqual(clean);
  expect(reader.dropNames()).toBe(0);

  // What was stored before the check existed is cleaned at the start.
  db.exec(
    "UPDATE incidents SET summary = 'Atacaron a la empresaria Ana Prueba.'",
  );
  expect(reader.dropNames()).toBe(1);
  expect(written()).toMatchObject({
    summary: "Atacaron a la empresaria [nombre omitido].",
  });
});

test("a name the story never introduces goes too, and a place with a first name stays", async () => {
  const summary = (name: string) =>
    `Un juzgado condenó a ${name} por un ataque en las avenidas Tomás Ejemplo y Pedro Muestra, cerca del colegio 3063 Patricia Modelo, en Víctor Larco Herrera.`;
  const { db, reader } = corpus(async () => [
    {
      id: 1,
      incidents: [
        {
          ...incident,
          summary: summary("David Prueba Ficticia"),
          evidence: "el asesinato de Rolando Ficticio",
          spot: "José Ejemplo",
        },
      ],
    },
  ]);
  await reader.readNotes(reader.take(new Set()));
  expect(
    db.query("SELECT summary, evidence, spot FROM incidents").get(),
  ).toEqual({
    summary: summary("[nombre omitido]"),
    evidence: "el asesinato de [nombre omitido]",
    spot: "José Ejemplo",
  });
});

test("a name joined to the place, office or app before it goes, and that word stays", async () => {
  const summary = (name: string) =>
    `El candidato regional de Tacna ${name} y el de Trujillo ${name} denunciaron al exministro del Interior ${name}, por el WhatsApp de ${name}, en la UPIS Dina Modelo.`;
  const { db, reader } = corpus(async () => [
    {
      id: 1,
      incidents: [{ ...incident, summary: summary("Dina Ficticia") }],
    },
  ]);
  await reader.readNotes(reader.take(new Set()));
  expect(db.query("SELECT summary FROM incidents").get()).toEqual({
    summary: summary("[nombre omitido]"),
  });
});

test("a story read by an older version is read again and its incidents replaced", async () => {
  const told = ["Primera lectura.", "Segunda lectura."];
  const { db, reader } = corpus(async (notes) => {
    const summary = told.shift()!;
    return notes.map((n) => ({
      id: n.id,
      incidents: [{ ...incident, summary }],
    }));
  });
  await reader.readNotes(reader.take(new Set()));
  expect(reader.requeue()).toBe(0);
  // Readings from before versions were kept have none.
  const first = "2026-03-05T00:00:00.000Z";
  db.query(
    "UPDATE readings SET version = NULL, first_read = ? WHERE article_id = 1",
  ).run(first);
  expect(reader.requeue()).toBe(1);
  await reader.readNotes(reader.take(new Set()));
  // Read again, it is not new to an analyst.
  expect(
    db.query("SELECT first_read FROM readings WHERE article_id = 1").get(),
  ).toEqual({ first_read: first });
  expect(
    db
      .query(
        "SELECT article_id, summary, count(name) names FROM incidents JOIN incident_groups ON incident_id = id GROUP BY id ORDER BY article_id",
      )
      .all(),
  ).toEqual([
    { article_id: 1, summary: "Segunda lectura.", names: 1 },
    { article_id: 3, summary: "Primera lectura.", names: 1 },
  ]);
});

test("a spent quota costs the stories no try", async () => {
  const { reader, status } = corpus(async () => {
    throw new OutOfQuota("limit");
  });
  const batch = reader.take(new Set());
  expect(reader.readNotes(batch)).rejects.toThrow("limit");
  await Promise.resolve();
  expect(status()).toEqual(["1 waiting 0", "2 unrelated 0", "3 waiting 0"]);
});

test("two calls at once never hold the same story", () => {
  const { reader } = corpus(async () => []);
  const held = new Set<number>();
  expect(reader.take(held).notes.map((n) => n.id)).toEqual([1, 3]);
  expect(reader.take(held).notes).toEqual([]);
});

test("a story that may name a gang goes to the stronger model", async () => {
  const asked: [string, number[]][] = [];
  const { db, reader } = corpus(async (notes, model) => {
    asked.push([model, notes.map((n) => n.id)]);
    return notes.map((n) => ({ id: n.id, incidents: [] }));
  });
  db.query("UPDATE articles SET text = text || ? WHERE id = 3").run(
    " Serían de “Los Ejemplos”.",
  );
  db.query("UPDATE articles SET text = text || ? WHERE id = 1").run(
    " Serían de una banda.",
  );
  await reader.readNotes(reader.take(new Set()));
  await reader.readNotes(reader.take(new Set()));
  expect(asked).toEqual([
    ["claude-haiku-5-5", [1]],
    ["claude-sonnet-5-6", [3]],
  ]);
});

test("a date without the words that say it is not kept", async () => {
  const { db, reader } = corpus(async (notes) =>
    notes.map(({ id }) => ({
      id,
      incidents: [{ ...incident, evidence: null, happened: "2026-03-03" }],
    })),
  );
  await reader.readNotes(reader.take(new Set()));
  expect(db.query("SELECT DISTINCT happened FROM incidents").all()).toEqual([
    { happened: null },
  ]);
});
