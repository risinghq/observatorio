import { describe, expect, test } from "bun:test";

import { unzipSync, strFromU8 } from "fflate";

import { createApp } from "../src/api.ts";
import type { AppDatabase } from "../src/db/index.ts";
import { edgeEvidence, edges, nodes } from "../src/db/schema.ts";
import { addAlias, getOrCreateDocument } from "../src/rules.ts";
import { monthStart } from "../src/views.ts";
import {
  catalogDomains,
  d1Db,
  fixture,
  sqliteDb,
  testConfig,
  type Fixture,
} from "./helpers.ts";

function apiSuite(label: string, makeDb: () => Promise<AppDatabase>) {
  describe(`api over ${label}`, () => {
    let app: ReturnType<typeof createApp>;
    let db: AppDatabase;
    let fx: Fixture;

    const get = async (path: string) => {
      const res = await app.fetch(new Request(`http://t${path}`));
      return { status: res.status, body: (await res.json()) as any } as const;
    };

    const setup = async () => {
      db = await makeDb();
      const config = testConfig();
      app = createApp(db, config);
      fx = await fixture(db, config);
    };

    test("catalogs lists the loaded domains", async () => {
      await setup();
      const { status, body } = await get("/api/v1/catalogs");
      expect(status).toBe(200);
      const domains = new Set(body.node_types.map((t: any) => t.domain));
      expect(domains).toEqual(new Set(catalogDomains()));
      expect(
        body.confidence_levels.find((c: any) => c.code === "judicial").rank,
      ).toBe(1);
    });

    test("nodes lists and filters", async () => {
      await setup();
      // A domain holds the nodes its edges or mentions touch; the fixture's
      // event has neither, so it is in no domain.
      let r = await get("/api/v1/nodes?domain=crimen-organizado");
      expect(r.status).toBe(200);
      expect(
        r.body.nodes
          .map((n: any) => n.id)
          .sort((a: number, b: number) => a - b),
      ).toEqual([fx.orgId, fx.placeId].sort((a, b) => a - b));
      r = await get("/api/v1/nodes?domain=el-nino");
      expect(r.body.nodes).toEqual([]);

      r = await get("/api/v1/nodes?domain=crimen-organizado&type=place");
      expect(r.body.nodes.map((n: any) => n.name)).toEqual(["Zona Portuaria"]);

      r = await get("/api/v1/nodes?departamento=Callao");
      expect(r.body.nodes.length).toBe(3);

      r = await get(
        "/api/v1/nodes?domain=crimen-organizado&confidence=judicial",
      );
      expect(
        r.body.nodes
          .map((n: any) => n.id)
          .sort((a: number, b: number) => a - b),
      ).toEqual([fx.orgId, fx.placeId].sort((a, b) => a - b));

      r = await get(
        "/api/v1/nodes?domain=crimen-organizado&confidence=hipotesis",
      );
      expect(r.body.nodes.length).toBe(2);
    });

    test("a profile lists the node's relations with their evidence", async () => {
      await setup();
      // The resolve pass stores a new node's own name as an alias.
      await addAlias(db, fx.orgId, "clan norte");
      const { status, body } = await get(`/api/v1/nodes/${fx.orgId}`);
      expect(status).toBe(200);
      expect(body.node.name).toBe("Clan Norte");
      expect(body.node.aliases).toEqual(["los del norte"]);
      expect(body.node.domains).toEqual(["crimen-organizado"]);
      expect(body.relations).toHaveLength(1);
      const [relation] = body.relations;
      expect(relation.direction).toBe("out");
      expect(relation.other.name).toBe("Zona Portuaria");
      expect(relation.confidence).toBe("judicial");
      expect(relation.reviewed).toBe(true);
      expect(relation.evidence.map((e: any) => e.ref)).toEqual([
        "https://example.org/nota-2",
        "https://example.org/nota-1",
      ]);

      // The place's id matches no edge id, so a domain read off the wrong
      // row would come back empty.
      const place = await get(`/api/v1/nodes/${fx.placeId}`);
      expect(place.body.node.domains).toEqual(["crimen-organizado"]);
      expect(place.body.relations[0].direction).toBe("in");
    });

    // D1 binds at most 100 parameters, so a hub's neighbours must stay in SQL.
    test("a profile loads for a node with more than 100 relations", async () => {
      await setup();
      // Chunks of 10 rows keep each insert under the same limit.
      for (let chunk = 0; chunk < 110; chunk += 10) {
        const names = Array.from(
          { length: 10 },
          (_, i) => `Lugar ${chunk + i}`,
        );
        const places = await db
          .insert(nodes)
          .values(names.map((name) => ({ name, type: "place" })))
          .returning({ id: nodes.id });
        const links = await db
          .insert(edges)
          .values(
            places.map((p) => ({
              sourceId: fx.orgId,
              targetId: p.id,
              typeDomain: "crimen-organizado",
              type: "OPERATES_IN",
            })),
          )
          .returning({ id: edges.id });
        await db.insert(edgeEvidence).values(
          links.map((l) => ({
            edgeId: l.id,
            documentId: fx.docId,
            confidenceDomain: "crimen-organizado",
            confidence: "prensa",
          })),
        );
      }
      const { status, body } = await get(`/api/v1/nodes/${fx.orgId}`);
      expect(status).toBe(200);
      expect(body.relations).toHaveLength(111);
    }, 30_000);

    test("a relation's confidence is its strongest evidence, not its newest", async () => {
      await setup();
      const newer = await getOrCreateDocument(db, {
        ref: "https://example.org/nota-3",
        published: "2026-03-01",
        title: "Rumor en la zona",
        domain: "crimen-organizado",
      });
      await db.insert(edgeEvidence).values({
        edgeId: fx.edgeId,
        documentId: newer,
        confidenceDomain: "crimen-organizado",
        confidence: "hipotesis",
      });
      const { body } = await get(`/api/v1/nodes/${fx.orgId}`);
      const [relation] = body.relations;
      expect(relation.confidence).toBe("judicial");
      expect(relation.evidence.map((e: any) => e.confidence)).toEqual([
        "judicial",
        "prensa",
        "hipotesis",
      ]);
    });

    test("the network lists actors with their reviewed relations and finds aliases", async () => {
      await setup();
      // A machine-filed relation: its only evidence awaits review.
      const [unreviewed] = await db
        .insert(edges)
        .values({
          sourceId: fx.orgId,
          targetId: fx.eventId,
          typeDomain: "crimen-organizado",
          type: "EXECUTES",
        })
        .returning({ id: edges.id });
      await db.insert(edgeEvidence).values({
        edgeId: unreviewed!.id,
        documentId: fx.docId,
        confidenceDomain: "crimen-organizado",
        confidence: "prensa",
        reviewed: false,
      });

      const totals = await get("/api/v1/network");
      expect(totals.body).toEqual({
        nodes: 3,
        edges: 2,
        reviewed: 1,
        dataAsOf: "2026-02-03",
      });

      // Without a query: actors only, so the place and the event are absent.
      const top = (await get("/api/v1/network/nodes")).body.nodes;
      expect(
        top.map((n: any) => [n.name, n.degree, n.reviewed, n.domains]),
      ).toEqual([["Clan Norte", 2, 1, ["crimen-organizado"]]]);
      const none = await get("/api/v1/network/nodes?domain=el-nino");
      expect(none.body.nodes).toEqual([]);

      const byAlias = (await get("/api/v1/network/nodes?q=del%20norte")).body
        .nodes;
      expect(byAlias.map((n: any) => [n.name, n.alias])).toEqual([
        ["Clan Norte", "los del norte"],
      ]);
      const byName = (await get("/api/v1/network/nodes?q=zona")).body.nodes;
      expect(
        byName.map((n: any) => [n.name, n.alias, n.degree, n.reviewed]),
      ).toEqual([["Zona Portuaria", null, 1, 1]]);
      const outside = await get("/api/v1/network/nodes?q=zona&domain=el-nino");
      expect(outside.body.nodes).toEqual([]);
    });

    test("node detail rejects unknown id", async () => {
      await setup();
      const { status } = await get("/api/v1/nodes/99999");
      expect(status).toBe(404);
    });

    test("documents list hides article text", async () => {
      await setup();
      const { status, body } = await get("/api/v1/documents");
      expect(status).toBe(200);
      expect(body.documents).toHaveLength(2);
      expect(body.documents[0].text).toBeUndefined();
    });

    test("export.zip contains one csv per table", async () => {
      await setup();
      const res = await app.fetch(new Request("http://t/api/v1/export.zip"));
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("application/zip");
      const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
      expect(Object.keys(files).sort()).toEqual([
        "aliases.csv",
        "document_domains.csv",
        "documents.csv",
        "edge_evidence.csv",
        "edges.csv",
        "nodes.csv",
      ]);
      const csv = strFromU8(files["nodes.csv"]!);
      expect(csv).toContain("Clan Norte");
      expect(csv.split("\n")[0]).toBe("id,name,type,departamento,ubigeo,notes");
    });

    test("export neutralises spreadsheet formulas", async () => {
      await setup();
      const { insertNode } = await import("../src/rules.ts");
      await insertNode(db, testConfig(), {
        name: "=cmd|'/c calc'!A0",
        type: "place",
      });
      const res = await app.fetch(new Request("http://t/api/v1/export.zip"));
      const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
      const csv = strFromU8(files["nodes.csv"]!);
      const line = csv.split("\n").find((l) => l.includes("calc"))!;
      expect(line.startsWith("'=")).toBe(false); // cell text, not formula
      expect(line).toContain("'=cmd");
    });

    test("export.xlsx holds the network by name, in Spanish", async () => {
      await setup();
      const { insertNode } = await import("../src/rules.ts");
      await insertNode(db, testConfig(), {
        name: "=cmd|'/c calc'!A0",
        type: "place",
      });
      const res = await app.fetch(new Request("http://t/api/v1/export.xlsx"));
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
      const book = strFromU8(files["xl/workbook.xml"]!);
      for (const name of ["Relaciones", "Evidencia", "Nodos", "Fuentes"]) {
        expect(book).toContain(`name="${name}"`);
      }
      const texts = (path: string) =>
        [...strFromU8(files[path]!).matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map(
          (m) => m[1],
        );
      // One relation, strongest confidence first, no ids anywhere.
      expect(texts("xl/worksheets/sheet1.xml").slice(10)).toEqual([
        "Clan Norte",
        "Organización",
        "Opera en",
        "Zona Portuaria",
        "Lugar",
        "Crimen organizado",
        "Judicial",
      ]);
      expect(strFromU8(files["xl/worksheets/sheet1.xml"]!)).toContain(
        "<v>2</v>",
      );
      const evidence = texts("xl/worksheets/sheet2.xml");
      expect(evidence).toContain("fallo firme");
      expect(evidence).toContain("https://example.org/nota-1");
      expect(evidence.indexOf("Judicial")).toBeLessThan(
        evidence.indexOf("Prensa"),
      );
      const nodeSheet = strFromU8(files["xl/worksheets/sheet3.xml"]!);
      expect(nodeSheet).toContain("los del norte");
      // Inline strings are never evaluated, so the name stays text.
      expect(nodeSheet).not.toContain("<f>");
      expect(texts("xl/worksheets/sheet3.xml")).toContain("=cmd|'/c calc'!A0");
    });

    test("writing a person is refused when ALLOW_PERSONS is false", async () => {
      db = await makeDb();
      app = createApp(db, testConfig({ allowPersons: false }));
      await fixture(db, testConfig());
      const res = await app.fetch(
        new Request("http://t/api/v1/nodes", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: "Persona Sintetica",
            domain: "crimen-organizado",
            type: "person",
          }),
        }),
      );
      expect(res.status).toBe(422);
      const body = (await res.json()) as any;
      expect(body.error).toBe("persons_disabled");
    });

    test("sources show each outlet's documents; an admin adds and pauses", async () => {
      await setup();
      const { sources } = await import("../src/db/schema.ts");
      await db.delete(sources);
      const send = async (path: string, method: string, body: unknown) => {
        const res = await app.fetch(
          new Request(`http://t/api/v1${path}`, {
            method,
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
        );
        return { status: res.status, body: (await res.json()) as any };
      };

      const feed = { outlet: "Diario Costero", url: "https://costero.pe/rss" };
      const added = await send("/sources", "POST", feed);
      expect(added.status).toBe(201);
      expect(added.body.source).toMatchObject({ ...feed, active: true });
      expect((await send("/sources", "POST", feed)).status).toBe(409);
      expect(
        (await send("/sources", "POST", { outlet: "X", url: "ftp://x" }))
          .status,
      ).toBe(400);

      let list = (await get("/api/v1/sources")).body.sources;
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({
        documents: 1,
        latest: "2026-01-15",
        backfill: false,
      });

      const id = added.body.source.id;
      expect(
        (await send(`/sources/${id}`, "PATCH", { active: false })).status,
      ).toBe(200);
      list = (await get("/api/v1/sources")).body.sources;
      expect(list[0].active).toBe(false);
      expect(
        (await send("/sources/99999", "PATCH", { active: true })).status,
      ).toBe(404);
    });

    test("a view sums up its domain from the catalog's saved view", async () => {
      await setup();
      const { mentions } = await import("../src/db/schema.ts");
      await db.insert(mentions).values([
        { documentId: fx.docId, proposedName: "Banda Sur" },
        // A linked mention is what puts the event in the story's domain.
        {
          documentId: fx.docId,
          proposedName: "Hecho de prueba",
          nodeId: fx.eventId,
          status: "linked",
        },
      ]);

      await getOrCreateDocument(db, {
        ref: "https://example.org/nota-del-mes",
        outlet: "Diario Costero",
        published: monthStart(),
        title: "Nota de este mes",
        domain: "crimen-organizado",
      });

      const list = (await get("/api/v1/views")).body.views;
      expect(list.map((v: any) => v.domain)).toEqual(catalogDomains());
      expect(list[0].code).toBe("crimen");
      expect(list[0].series).toBe("Extorsión");
      expect(list[0].month).toBe(1);

      const { status, body } = await get(
        "/api/v1/views/crimen-organizado/crimen",
      );
      expect(status).toBe(200);
      expect(body.view.name).toBe("Crimen organizado y delincuencia común");
      expect(body.figures).toEqual({
        stories: 3,
        storiesThisMonth: 1,
        pending: 1,
        nodes: 3,
        edges: 1,
        reviewedEdges: 1,
      });
      // 2026-01-15 is a Thursday and 2026-02-03 a Tuesday.
      expect(body.storiesByWeek.slice(0, 2)).toEqual([
        { week: "2026-01-12", count: 1 },
        { week: "2026-02-02", count: 1 },
      ]);
      expect(body.factsByType).toEqual([{ type: "extorsion", count: 1 }]);
      // a place is where actors operate, not an actor
      expect(body.actors.map((a: any) => [a.name, a.reviewed])).toEqual([
        ["Clan Norte", 1],
      ]);
      // The January story still holds a proposed mention.
      expect(body.recent.map((r: any) => [r.title, r.reviewed])).toEqual([
        ["Nota de este mes", true],
        ["Fallo en primera instancia", true],
        ["Operativo en el puerto", false],
      ]);

      expect((await get("/api/v1/views/el-nino/nada")).status).toBe(404);
    });

    test("a reader reads sources but cannot add one", async () => {
      db = await makeDb();
      app = createApp(db, testConfig({ mode: "cloud" }));
      const { users } = await import("../src/db/schema.ts");
      const { createSession } = await import("../src/accounts.ts");
      const { SESSION_COOKIE } = await import("../src/auth.ts");
      await db
        .insert(users)
        .values({ email: "reader@x.pe", role: "reader" })
        .onConflictDoNothing();
      const cookie = `${SESSION_COOKIE}=${await createSession(db, "reader@x.pe", Date.now())}`;
      const list = await app.fetch(
        new Request("http://t/api/v1/sources", { headers: { cookie } }),
      );
      expect(list.status).toBe(200);
      const add = await app.fetch(
        new Request("http://t/api/v1/sources", {
          method: "POST",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({ outlet: "X", url: "https://x.pe/rss" }),
        }),
      );
      expect(add.status).toBe(403);
    });

    test("a reader cannot write", async () => {
      db = await makeDb();
      app = createApp(db, testConfig({ mode: "cloud" }));
      const { users } = await import("../src/db/schema.ts");
      const { createSession } = await import("../src/accounts.ts");
      const { SESSION_COOKIE } = await import("../src/auth.ts");
      await db
        .insert(users)
        .values({ email: "reader@x.pe", role: "reader" })
        .onConflictDoNothing();
      const token = await createSession(db, "reader@x.pe", Date.now());
      const res = await app.fetch(
        new Request("http://t/api/v1/nodes", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: `${SESSION_COOKIE}=${token}`,
          },
          body: JSON.stringify({
            name: "X",
            domain: "crimen-organizado",
            type: "place",
          }),
        }),
      );
      expect(res.status).toBe(403);
    });
  });
}

apiSuite("bun:sqlite", sqliteDb);
apiSuite("D1", d1Db);

test("this month is Peru's month, not UTC's", () => {
  // 22:00 on 30 November in Lima is already December in UTC.
  expect(monthStart(new Date("2026-12-01T03:00:00Z"))).toBe("2026-11-01");
});
