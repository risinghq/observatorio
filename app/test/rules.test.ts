import { beforeAll, describe, expect, test } from "bun:test";

import { loadCatalogDir } from "../src/catalogs.ts";
import { users } from "../src/db/schema.ts";
import type { AppDatabase } from "../src/db/index.ts";
import {
  addAlias,
  edgeConfidence,
  getOrCreateDocument,
  insertEdge,
  insertNode,
  typeAncestors,
} from "../src/rules.ts";
import {
  catalogDomains,
  fixture,
  sqliteDb,
  testConfig,
  type Fixture,
} from "./helpers.ts";

describe("graph rules", () => {
  let db: AppDatabase;
  let fx: Fixture;
  const config = testConfig();

  beforeAll(async () => {
    db = await sqliteDb();
    fx = await fixture(db, config);
  });

  test("an edge needs at least one evidence row", async () => {
    await expect(
      insertEdge(db, {
        sourceId: fx.orgId,
        targetId: fx.placeId,
        domain: "crimen-organizado",
        type: "OPERATES_IN",
        evidence: [],
      }),
    ).rejects.toMatchObject({ code: "evidence_required" });
  });

  test("an edge's confidence is the strongest rank among its evidence", async () => {
    const confidence = await edgeConfidence(db, fx.edgeId);
    expect(confidence).toEqual({ code: "judicial", rank: 1 });
  });

  test("edge type check walks up type parents", async () => {
    const ancestors = await typeAncestors(db, "crimen-organizado", "extorsion");
    expect(ancestors.has("event")).toBe(true);

    const id = await insertEdge(db, {
      sourceId: fx.orgId,
      targetId: fx.eventId,
      domain: "crimen-organizado",
      type: "EXECUTES",
      evidence: [{ documentId: fx.docId, confidence: "prensa" }],
    });
    expect(id).toBeGreaterThan(0);

    await expect(
      insertEdge(db, {
        sourceId: fx.placeId,
        targetId: fx.orgId,
        domain: "crimen-organizado",
        type: "EXECUTES",
        evidence: [{ documentId: fx.docId, confidence: "prensa" }],
      }),
    ).rejects.toMatchObject({ code: "type_not_allowed" });
  });

  test("no two aliases point to two different nodes", async () => {
    await expect(
      addAlias(db, fx.placeId, "los del norte"),
    ).rejects.toMatchObject({ code: "alias_in_use" });
    await expect(
      insertNode(db, config, {
        name: "otro",
        domain: "crimen-organizado",
        type: "organization",
        aliases: ["Los Del Norte"],
      }),
    ).rejects.toMatchObject({ code: "alias_in_use" });
  });

  test("no duplicate (source, type, target)", async () => {
    await expect(
      insertEdge(db, {
        sourceId: fx.orgId,
        targetId: fx.placeId,
        domain: "crimen-organizado",
        type: "OPERATES_IN",
        evidence: [{ documentId: fx.docId, confidence: "prensa" }],
      }),
    ).rejects.toMatchObject({ code: "duplicate_edge" });
  });

  test("edges cannot join nodes across domains", async () => {
    const ninoOrg = await insertNode(db, config, {
      name: "Institución N",
      domain: "el-nino",
      type: "organization",
    });
    await expect(
      insertEdge(db, {
        sourceId: ninoOrg,
        targetId: fx.placeId,
        domain: "crimen-organizado",
        type: "OPERATES_IN",
        evidence: [{ documentId: fx.docId, confidence: "prensa" }],
      }),
    ).rejects.toMatchObject({ code: "cross_domain" });
    const alerta = await insertNode(db, config, {
      name: "Alerta N",
      domain: "el-nino",
      type: "alerta",
    });
    const id = await insertEdge(db, {
      sourceId: ninoOrg,
      targetId: alerta,
      domain: "el-nino",
      type: "EMITS",
      evidence: [{ documentId: fx.docId, confidence: "oficial" }],
    });
    expect(id).toBeGreaterThan(0);
  });

  test("document refs are URLs or closed:<sha256>", async () => {
    for (const bad of ["not-a-url", "https://?"]) {
      await expect(
        getOrCreateDocument(db, {
          ref: bad,
          title: "x",
          domain: "crimen-organizado",
        }),
      ).rejects.toMatchObject({ code: "invalid_ref" });
    }
    const url = await getOrCreateDocument(db, {
      ref: "https://example.org/ok",
      title: "x",
      domain: "crimen-organizado",
    });
    const closed = await getOrCreateDocument(db, {
      ref: `closed:${"a".repeat(64)}`,
      title: "x",
      domain: "crimen-organizado",
    });
    expect(url).toBeGreaterThan(0);
    expect(closed).toBeGreaterThan(0);
  });
});

describe("catalogs", () => {
  test("a domain loads from one yaml file", async () => {
    const db = await sqliteDb();
    const domains = await loadCatalogDir(db, "../catalogs");
    expect(domains.sort()).toEqual(catalogDomains());
  });

  test("seed user exists after local admin ensure", async () => {
    const db = await sqliteDb();
    const { ensureLocalAdmin } = await import("../src/auth.ts");
    await ensureLocalAdmin(db, testConfig());
    const row = await db.select().from(users).get();
    expect(row?.role).toBe("admin");
  });
});
