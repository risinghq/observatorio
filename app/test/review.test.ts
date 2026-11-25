import { describe, expect, test } from "bun:test";

import { eq } from "drizzle-orm";

import type { AppDatabase } from "../src/db/index.ts";
import {
  claims,
  documentExclusions,
  documents,
  edgeEvidence,
  edges,
  layout,
  mentions,
  nodeAttributes,
  users,
} from "../src/db/schema.ts";
import { recomputeLayout } from "../src/layout.ts";
import { resolveDocument } from "../src/review.ts";
import { getOrCreateDocument, insertEdge, insertNode } from "../src/rules.ts";
import {
  createApp,
  d1Db,
  fixture,
  sqliteDb,
  testConfig,
  type Fixture,
} from "./helpers.ts";

type ReviewFixture = Fixture & {
  otherDocId: number;
  m1: number;
  m2: number;
  m3: number;
  c1: number;
  c2: number;
};

async function reviewFixture(
  db: AppDatabase,
  config: ReturnType<typeof testConfig>,
  fx: Fixture,
): Promise<Omit<ReviewFixture, keyof Fixture>> {
  const otherDocId = await getOrCreateDocument(db, {
    ref: "https://example.org/nota-3",
    outlet: "Portal Norte",
    published: "2026-03-10",
    title: "Sin evidencia confirmada",
    domain: "crimen-organizado",
  });
  const ins = async (name: string, docId: number) =>
    (await db
      .insert(mentions)
      .values({
        documentId: docId,
        proposedName: name,
        excerpt: `…${name}…`,
      })
      .returning({ id: mentions.id })
      .get())!.id;
  const m1 = await ins("Clan Norte", fx.docId);
  const m2 = await ins("Zona Portuaria", fx.docId);
  const m3 = await ins("Red Misteriosa", otherDocId);
  const c1 = (await db
    .insert(claims)
    .values({
      documentId: fx.docId,
      subjectMentionId: m1,
      objectMentionId: m2,
      typeDomain: "crimen-organizado",
      type: "OPERATES_IN",
      confidence: "prensa",
      excerpt: "la organización opera en la zona",
    })
    .returning({ id: claims.id })
    .get())!.id;
  const c2 = (await db
    .insert(claims)
    .values({
      documentId: otherDocId,
      subjectMentionId: m1,
      objectMentionId: m3,
      typeDomain: "crimen-organizado",
      type: "OPERATES_IN",
      confidence: "hipotesis",
      excerpt: "posible expansión",
    })
    .returning({ id: claims.id })
    .get())!.id;
  return { otherDocId, m1, m2, m3, c1, c2 };
}

function apiSuite(label: string, makeDb: () => Promise<AppDatabase>) {
  describe(`review over ${label}`, () => {
    let app: ReturnType<typeof createApp>;
    let db: AppDatabase;
    let fx: ReviewFixture;
    let config: ReturnType<typeof testConfig>;

    const get = async (path: string) => {
      const res = await app.fetch(new Request(`http://t${path}`));
      return { status: res.status, body: (await res.json()) as any };
    };
    const send = async (path: string, method: string, body?: unknown) => {
      const res = await app.fetch(
        new Request(`http://t${path}`, {
          method,
          headers:
            body === undefined ? {} : { "content-type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
      );
      return { status: res.status, body: (await res.json()) as any };
    };
    const setRole = (role: string) =>
      db
        .update(users)
        .set({ role: role as never })
        .where(eq(users.email, config.localAdminEmail));

    const setup = async () => {
      db = await makeDb();
      config = testConfig();
      app = createApp(db, config);
      const base = await fixture(db, config);
      fx = { ...base, ...(await reviewFixture(db, config, base)) };
    };

    test("queues page through more than 100 pending items", async () => {
      await setup();
      for (let start = 0; start < 105; start += 10) {
        const nums = Array.from(
          { length: Math.min(10, 105 - start) },
          (_, i) => start + i,
        );
        await db.insert(mentions).values(
          nums.map((i) => ({
            documentId: fx.docId,
            proposedName: `Mención ${i}`,
          })),
        );
        await db.insert(claims).values(
          nums.map(() => ({
            documentId: fx.docId,
            subjectMentionId: fx.m1,
            objectMentionId: fx.m2,
            typeDomain: "crimen-organizado",
            type: "OPERATES_IN",
            confidence: "prensa",
            excerpt: "en la zona",
          })),
        );
        await db.insert(documents).values(
          nums.map((i) => ({
            ref: `https://example.org/page-${i}`,
            title: `Documento ${i}`,
            domain: "social",
            published: "2026-11-25",
          })),
        );
      }
      for (const key of ["mentions", "claims", "documents"]) {
        const first = (await get(`/api/v1/review/${key}?page=0`)).body[key];
        const second = (await get(`/api/v1/review/${key}?page=1`)).body[key];
        expect(first).toHaveLength(100);
        expect(second.length).toBeGreaterThan(0);
        expect(
          new Set([...first, ...second].map((row: any) => row.id)).size,
        ).toBe(first.length + second.length);
      }
      const first = (await get("/api/v1/review/mentions?page=0")).body.mentions;
      const second = (await get("/api/v1/review/mentions?page=1")).body
        .mentions;
      expect(first[0].proposedName).toBe("Mención 104");
      expect(second.some((row: any) => row.id === fx.m1)).toBe(true);
    });

    test("a claim confirms only when both mentions are linked", async () => {
      await setup();
      let r = await send("/api/v1/review/claims/confirm", "POST", {
        ids: [fx.c1],
      });
      expect(r.body.done).toEqual([]);
      expect(r.body.failed[0].error).toBe("mentions_not_linked");

      await send("/api/v1/review/mentions/link", "POST", {
        ids: [fx.m1],
        nodeId: fx.orgId,
      });
      r = await send("/api/v1/review/claims/confirm", "POST", {
        ids: [fx.c1],
      });
      expect(r.body.done).toEqual([]);

      await send("/api/v1/review/mentions/link", "POST", {
        ids: [fx.m2],
        nodeId: fx.placeId,
      });
      r = await send("/api/v1/review/claims/confirm", "POST", {
        ids: [fx.c1],
      });
      expect(r.body.done).toEqual([fx.c1]);
      expect(r.body.failed).toEqual([]);

      const detail = await get(`/api/v1/nodes/${fx.orgId}`);
      const edge = detail.body.edges.find(
        (e: any) => e.type === "OPERATES_IN" && e.targetId === fx.placeId,
      );
      expect(edge).toBeTruthy();
      const confirmed = await get("/api/v1/review/claims?status=confirmed");
      expect(confirmed.body.claims[0].edgeId).toBe(edge.id);
    });

    test("discarding a mention rejects its pending claims", async () => {
      await setup();
      const r = await send("/api/v1/review/mentions/discard", "POST", {
        ids: [fx.m3],
      });
      expect(r.body.done).toEqual([fx.m3]);
      const row = await db
        .select({ status: claims.status })
        .from(claims)
        .where(eq(claims.id, fx.c2))
        .get();
      expect(row?.status).toBe("rejected");
    });

    test("merge moves edges, aliases and attributes to the survivor", async () => {
      await setup();
      const dupId = await insertNode(db, config, {
        name: "Clan del Norte",
        domain: "crimen-organizado",
        type: "organization",
        aliases: ["nortecitos"],
      });
      await db.insert(nodeAttributes).values({
        nodeId: dupId,
        key: "date",
        value: "2026-04-01",
      });
      await insertEdge(db, {
        sourceId: dupId,
        targetId: fx.eventId,
        domain: "crimen-organizado",
        type: "EXECUTES",
        evidence: [
          { documentId: fx.docId, confidence: "prensa", excerpt: "x" },
        ],
      });

      const r = await send("/api/v1/review/merges", "POST", {
        mergedId: dupId,
        survivorId: fx.orgId,
      });
      expect(r.status).toBe(200);

      expect((await get(`/api/v1/nodes/${dupId}`)).status).toBe(404);
      const org = await get(`/api/v1/nodes/${fx.orgId}`);
      expect(org.body.node.aliases.map((a: any) => a.alias)).toContain(
        "nortecitos",
      );
      const exec = org.body.edges.find((e: any) => e.type === "EXECUTES");
      expect(exec.targetId).toBe(fx.eventId);
      const attr = await db
        .select()
        .from(nodeAttributes)
        .where(eq(nodeAttributes.nodeId, fx.orgId));
      expect(attr.map((a) => a.value)).toContain("2026-04-01");
    });

    test("merge with a duplicate edge backed by a confirmed claim", async () => {
      await setup();
      const dupId = await insertNode(db, config, {
        name: "Clan Norte Bis",
        domain: "crimen-organizado",
        type: "organization",
      });
      const ms = (await db
        .insert(mentions)
        .values({
          documentId: fx.docId,
          proposedName: "Clan Norte Bis",
          excerpt: "x",
        })
        .returning({ id: mentions.id })
        .get())!.id;
      const mo = (await db
        .insert(mentions)
        .values({
          documentId: fx.docId,
          proposedName: "Hecho de prueba",
          excerpt: "x",
        })
        .returning({ id: mentions.id })
        .get())!.id;
      const cid = (await db
        .insert(claims)
        .values({
          documentId: fx.docId,
          subjectMentionId: ms,
          objectMentionId: mo,
          typeDomain: "crimen-organizado",
          type: "EXECUTES",
          confidence: "judicial",
          excerpt: "dup ejecuta el hecho",
        })
        .returning({ id: claims.id })
        .get())!.id;
      await send("/api/v1/review/mentions/link", "POST", {
        ids: [ms],
        nodeId: dupId,
      });
      await send("/api/v1/review/mentions/link", "POST", {
        ids: [mo],
        nodeId: fx.eventId,
      });
      const conf = await send("/api/v1/review/claims/confirm", "POST", {
        ids: [cid],
      });
      expect(conf.body.done).toEqual([cid]);

      const survivorEdgeId = await insertEdge(db, {
        sourceId: fx.orgId,
        targetId: fx.eventId,
        domain: "crimen-organizado",
        type: "EXECUTES",
        evidence: [
          {
            documentId: fx.otherDocId,
            confidence: "investigacion",
            excerpt: "sobreviviente",
          },
        ],
      });

      const r = await send("/api/v1/review/merges", "POST", {
        mergedId: dupId,
        survivorId: fx.orgId,
      });
      expect(r.status).toBe(200);

      const claim = await db
        .select({ edgeId: claims.edgeId })
        .from(claims)
        .where(eq(claims.id, cid))
        .get();
      expect(claim?.edgeId).toBe(survivorEdgeId);

      const detail = await get(`/api/v1/nodes/${fx.orgId}`);
      const edge = detail.body.edges.find((e: any) => e.id === survivorEdgeId);
      expect(edge.evidence.map((ev: any) => ev.title).sort()).toEqual(
        ["Operativo en el puerto", "Sin evidencia confirmada"].sort(),
      );
    });

    test("merge endpoint needs the supervisor role", async () => {
      await setup();
      await setRole("analyst");
      const r = await send("/api/v1/review/merges", "POST", {
        mergedId: 1,
        survivorId: 2,
      });
      expect(r.status).toBe(403);
    });

    test("deleting a document cascades and keeps confirmed edges", async () => {
      await setup();
      // docId without confirmed evidence: analyst can delete, mentions+claims go
      await setRole("analyst");
      let r = await send(`/api/v1/review/documents/${fx.otherDocId}`, "DELETE");
      expect(r.status).toBe(200);
      const mentionsLeft = await db
        .select({ id: mentions.id })
        .from(mentions)
        .where(eq(mentions.documentId, fx.otherDocId));
      const claimsLeft = await db
        .select({ id: claims.id })
        .from(claims)
        .where(eq(claims.documentId, fx.otherDocId));
      expect(mentionsLeft).toEqual([]);
      expect(claimsLeft).toEqual([]);

      // the deleted ref stays out forever
      const excl = await db
        .select()
        .from(documentExclusions)
        .where(eq(documentExclusions.ref, "https://example.org/nota-3"))
        .get();
      expect(excl).toBeTruthy();
      await expect(
        getOrCreateDocument(db, {
          ref: "https://example.org/nota-3",
          title: "otra vez",
          domain: "crimen-organizado",
        }),
      ).rejects.toThrow(/deleted before/);

      // a document backing confirmed evidence needs supervisor
      const evidenceDoc = fx.docId;
      r = await send(`/api/v1/review/documents/${evidenceDoc}`, "DELETE");
      expect(r.status).toBe(403);
      expect(r.body.error).toBe("evidence_requires_supervisor");

      await setRole("supervisor");
      r = await send(`/api/v1/review/documents/${evidenceDoc}`, "DELETE");
      expect(r.status).toBe(200);
      const org = await get(`/api/v1/nodes/${fx.orgId}`);
      const edge = org.body.edges.find((e: any) => e.id === fx.edgeId);
      expect(edge).toBeTruthy();
      // the edge stays; only the deleted document's evidence is unlinked,
      // and the remaining evidence still cites the second document
      expect(edge.evidence.length).toBe(1);
      expect(edge.evidence[0].title).toBe("Fallo en primera instancia");
    });

    const machineStory = async () => {
      const documentId = await getOrCreateDocument(db, {
        ref: "https://example.org/nota-maquina",
        title: "Nota cosechada",
        domain: "crimen-organizado",
      });
      const ins = async (proposedName: string, proposedType: string | null) =>
        (await db
          .insert(mentions)
          .values({
            documentId,
            domain: "crimen-organizado",
            proposedName,
            proposedType,
          })
          .returning({ id: mentions.id })
          .get())!.id;
      const alias = await ins("LOS DEL NORTE", "organization");
      const place = await ins("zona portuaria", "place");
      const fresh = await ins("Callao Sur", "place");
      const loose = await ins("Vecinos", "organization");
      const untyped = await ins("Algo", null);
      const claim = async (s: number, o: number, confidence: string) =>
        (await db
          .insert(claims)
          .values({
            documentId,
            subjectMentionId: s,
            objectMentionId: o,
            typeDomain: "crimen-organizado",
            type: "OPERATES_IN",
            confidence,
          })
          .returning({ id: claims.id })
          .get())!.id;
      const known = await claim(alias, place, "judicial");
      const created = await claim(alias, fresh, "prensa");
      const stuck = await claim(alias, untyped, "prensa");
      return { documentId, loose, known, created, stuck };
    };

    test("the machine pass links names, creates what claims need, and leaves the rest", async () => {
      await setup();
      const story = await machineStory();
      const result = await resolveDocument(
        db,
        config,
        "harvest",
        story.documentId,
        "crimen-organizado",
      );
      expect(result).toEqual({ linked: 2, created: 1, facts: 2, left: 1 });

      const byId = new Map(
        (
          await db
            .select()
            .from(claims)
            .where(eq(claims.documentId, story.documentId))
        ).map((c) => [c.id, c]),
      );
      expect(byId.get(story.known)!.edgeId).toBe(fx.edgeId);
      expect(byId.get(story.created)!.status).toBe("confirmed");
      expect(byId.get(story.stuck)!.status).toBe("proposed");
      const loose = await db
        .select()
        .from(mentions)
        .where(eq(mentions.id, story.loose))
        .get();
      expect(loose!.status).toBe("proposed");

      // a reviewer's evidence keeps the edge reviewed in the graph
      const graph = await get("/api/v1/graph?domain=crimen-organizado");
      const edgeOf = (id: number) =>
        graph.body.edges.find((e: any) => e.id === id);
      expect(edgeOf(fx.edgeId).reviewed).toBe(true);
      expect(edgeOf(byId.get(story.created)!.edgeId!).reviewed).toBe(false);

      const queue = await get("/api/v1/review/evidence");
      expect(queue.body.evidence.map((e: any) => e.suggested).sort()).toEqual([
        "judicial",
        "prensa",
      ]);
      expect((await get("/api/v1/review/summary")).body.evidence).toBe(2);
    });

    test("a reviewer validates or rejects machine evidence", async () => {
      await setup();
      const story = await machineStory();
      await resolveDocument(
        db,
        config,
        "harvest",
        story.documentId,
        "crimen-organizado",
      );
      const queue = (await get("/api/v1/review/evidence")).body.evidence;
      const onKnown = queue.find((e: any) => e.edgeId === fx.edgeId);
      const onNew = queue.find((e: any) => e.edgeId !== fx.edgeId);

      await setRole("analyst");
      let r = await send("/api/v1/review/evidence/validate", "POST", {
        ids: [onKnown.id],
      });
      expect(r.body.done).toEqual([onKnown.id]);
      const kept = await db
        .select()
        .from(edgeEvidence)
        .where(eq(edgeEvidence.id, onKnown.id))
        .get();
      expect(kept).toMatchObject({ reviewed: true, confidence: "judicial" });
      r = await send("/api/v1/review/evidence/validate", "POST", {
        ids: [onKnown.id],
      });
      expect(r.body.failed[0].error).toBe("already_reviewed");

      r = await send("/api/v1/review/evidence/reject", "POST", {
        ids: [onNew.id],
      });
      expect(r.body.done).toEqual([onNew.id]);
      const gone = await db
        .select()
        .from(edges)
        .where(eq(edges.id, onNew.edgeId))
        .get();
      expect(gone).toBeUndefined();
      const claim = await db
        .select()
        .from(claims)
        .where(eq(claims.id, story.created))
        .get();
      expect(claim).toMatchObject({ status: "rejected", edgeId: null });
    });

    test("deleting a story takes its unreviewed facts with it", async () => {
      await setup();
      const story = await machineStory();
      await resolveDocument(
        db,
        config,
        "harvest",
        story.documentId,
        "crimen-organizado",
      );
      const created = await db
        .select({ edgeId: claims.edgeId })
        .from(claims)
        .where(eq(claims.id, story.created))
        .get();
      await setRole("supervisor");
      const r = await send(
        `/api/v1/review/documents/${story.documentId}`,
        "DELETE",
      );
      expect(r.status).toBe(200);
      const left = await db
        .select({ id: edges.id })
        .from(edges)
        .where(eq(edges.id, created!.edgeId!))
        .get();
      expect(left).toBeUndefined();
      const known = await db
        .select({ id: edgeEvidence.id })
        .from(edgeEvidence)
        .where(eq(edgeEvidence.edgeId, fx.edgeId));
      expect(known.length).toBe(2);
    });

    test("closed CSV upload is idempotent and marks documents restricted", async () => {
      await setup();
      const csv =
        "titulo,texto,fecha,fuente\n" +
        '"Informe reservado","El clan controla el puerto.",2026-05-01,"Fuente interna"\n' +
        '"Sin texto","",2026-05-02,"Fuente interna"\n';
      const post = async () => {
        const res = await app.fetch(
          new Request(
            "http://t/api/v1/review/documents/closed?domain=crimen-organizado",
            { method: "POST", body: csv },
          ),
        );
        return res.json() as Promise<any>;
      };

      let r = await post();
      expect(r.added).toBe(1);
      expect(r.skipped).toBe(0);
      expect(r.errors.length).toBe(1);

      r = await post();
      expect(r.added).toBe(0);
      expect(r.skipped).toBe(1);

      const docs = await get("/api/v1/review/documents?q=reservado");
      expect(docs.body.documents[0].restricted).toBe(true);
    });
  });
}

describe("layout determinism", () => {
  test("recompute writes identical layout rows on fresh databases", async () => {
    const run = async () => {
      const db = await sqliteDb();
      const config = testConfig();
      const fx = await fixture(db, config);
      await insertEdge(db, {
        sourceId: fx.orgId,
        targetId: fx.eventId,
        domain: "crimen-organizado",
        type: "EXECUTES",
        evidence: [
          { documentId: fx.docId, confidence: "prensa", excerpt: "x" },
        ],
      });
      const a = await insertNode(db, config, {
        name: "Grupo Alfa",
        domain: "crimen-organizado",
        type: "organization",
      });
      const b = await insertNode(db, config, {
        name: "Puerto Alfa",
        domain: "crimen-organizado",
        type: "place",
      });
      const e2 = await insertNode(db, config, {
        name: "Robo Alfa",
        domain: "crimen-organizado",
        type: "extorsion",
      });
      await insertEdge(db, {
        sourceId: a,
        targetId: b,
        domain: "crimen-organizado",
        type: "OPERATES_IN",
        evidence: [
          { documentId: fx.docId, confidence: "prensa", excerpt: "x" },
        ],
      });
      await insertEdge(db, {
        sourceId: a,
        targetId: e2,
        domain: "crimen-organizado",
        type: "EXECUTES",
        evidence: [
          { documentId: fx.docId, confidence: "prensa", excerpt: "x" },
        ],
      });
      await recomputeLayout(db);
      return db
        .select({
          nodeId: layout.nodeId,
          x: layout.x,
          y: layout.y,
          community: layout.community,
          degree: layout.degree,
        })
        .from(layout)
        .orderBy(layout.nodeId);
    };
    const [r1, r2] = await Promise.all([run(), run()]);
    expect(r1).toEqual(r2);
    expect(new Set(r1.map((r) => r.community)).size).toBeGreaterThan(1);
  });
});

apiSuite("bun:sqlite", sqliteDb);
apiSuite("d1", d1Db);
