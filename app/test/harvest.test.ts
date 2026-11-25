import { describe, expect, test } from "bun:test";

import { eq } from "drizzle-orm";

import { createApp } from "../src/api.ts";
import type { AppDatabase } from "../src/db/index.ts";
import {
  claims,
  documentExclusions,
  mentions,
  sources,
} from "../src/db/schema.ts";
import { domainRules, planHarvest } from "../src/harvest.ts";
import { d1Db, fixture, sqliteDb, testConfig } from "./helpers.ts";

const TOKEN = "harvest-secret";

const note = (overrides: Record<string, unknown> = {}) => ({
  ref: "https://diario.pe/nota-extorsion",
  outlet: "Diario",
  published: "2026-11-20",
  title: "Extorsión a transportistas en Trujillo",
  summary: "Una banda cobraba cupos a empresas de transporte en Trujillo.",
  domain: "crimen-organizado",
  mentions: [
    {
      name: "Los Pulpos",
      type: "organization",
      excerpt: "la banda Los Pulpos",
    },
    { name: "Trujillo", type: "place", excerpt: "en Trujillo" },
    { name: "los pulpos", type: "organization", excerpt: "Los Pulpos" },
    { name: "Juan Pérez", type: "person", excerpt: "alias Juan" },
  ],
  claims: [
    {
      subject: 0,
      object: 1,
      type: "OPERATES_IN",
      confidence: "prensa",
      excerpt: "opera en Trujillo",
    },
    {
      subject: 2,
      object: 1,
      type: "OPERATES_IN",
      confidence: "prensa",
      excerpt: "repetida",
    },
    {
      subject: 3,
      object: 0,
      type: "LEADS",
      confidence: "prensa",
      excerpt: "lidera la banda",
    },
    {
      subject: 1,
      object: 0,
      type: "OPERATES_IN",
      confidence: "prensa",
      excerpt: "al revés",
    },
  ],
  ...overrides,
});

function harvestSuite(label: string, makeDb: () => Promise<AppDatabase>) {
  describe(`harvest api over ${label}`, () => {
    let db: AppDatabase;
    let app: ReturnType<typeof createApp>;

    const call = async (
      path: string,
      body?: unknown,
      token: string | null = TOKEN,
    ) => {
      const res = await app.fetch(
        new Request(`http://t/api/v1/harvest${path}`, {
          method: body === undefined ? "GET" : "POST",
          headers: {
            "content-type": "application/json",
            ...(token ? { authorization: `Bearer ${token}` } : {}),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
      );
      const text = await res.text();
      return {
        status: res.status,
        body: res.ok ? (JSON.parse(text) as any) : text,
      };
    };

    const setup = async (harvestToken: string | null = TOKEN) => {
      db = await makeDb();
      const config = testConfig({ harvestToken });
      app = createApp(db, config);
      await fixture(db, config);
    };

    test("the routes do not exist without a token", async () => {
      await setup(null);
      expect((await call("/setup")).status).toBe(404);
    });

    test("a wrong or missing bearer is refused", async () => {
      await setup();
      expect((await call("/setup", undefined, "wrong")).status).toBe(401);
      expect((await call("/setup", undefined, null)).status).toBe(401);
      const r = await call("/setup");
      expect(r.status).toBe(200);
      expect(r.body).toEqual({ allowPersons: false });
    });

    test("sources gives the active feeds, and sitemaps only on backfill", async () => {
      await setup();
      await db.delete(sources);
      await db.insert(sources).values([
        { outlet: "Diario Costero", url: "https://costero.pe/rss" },
        {
          outlet: "Diario Costero",
          url: "https://costero.pe/sitemap.xml",
          backfill: true,
        },
        { outlet: "Radio Andina", url: "https://andina.pe/rss", active: false },
      ]);
      const urls = async (path: string) =>
        (await call(path)).body.sources.map((s: any) => s.url);
      expect(await urls("/sources")).toEqual(["https://costero.pe/rss"]);
      expect(await urls("/sources?backfill=1")).toEqual([
        "https://costero.pe/rss",
        "https://costero.pe/sitemap.xml",
      ]);
      expect((await call("/sources", undefined, null)).status).toBe(401);
    });

    test("a document lands in review without persons or bad claims", async () => {
      await setup();
      const r = await call("/documents", note());
      expect(r.status).toBe(201);
      expect(r.body.mentions).toBe(2);
      expect(r.body.claims).toBe(1);
      expect(r.body.dropped.length).toBe(3);

      const ms = await db
        .select()
        .from(mentions)
        .where(eq(mentions.documentId, r.body.documentId));
      expect(ms.map((m) => [m.proposedName, m.proposedType])).toEqual([
        ["Los Pulpos", "organization"],
        ["Trujillo", "place"],
      ]);
      const cs = await db
        .select()
        .from(claims)
        .where(eq(claims.documentId, r.body.documentId));
      expect(cs.length).toBe(1);
      expect(cs[0]!.subjectMentionId).toBe(ms[0]!.id);

      const queue = await app.fetch(
        new Request("http://t/api/v1/review/mentions"),
      );
      const listed = ((await queue.json()) as any).mentions;
      expect(listed.some((m: any) => m.proposedType === "place")).toBe(true);

      expect((await call("/documents", note())).status).toBe(409);
    });

    test("known lists stored, skipped and deleted refs", async () => {
      await setup();
      await call("/documents", note());
      await call("/skip", { ref: "https://diario.pe/farandula", reason: "x" });
      await call("/skip", { ref: "https://diario.pe/farandula", reason: "x" });
      await db.insert(documentExclusions).values({
        ref: "https://diario.pe/borrada",
        deletedBy: "ana@example.org",
      });
      const refs = [
        "https://diario.pe/nota-extorsion",
        "https://diario.pe/farandula",
        "https://diario.pe/borrada",
        "https://diario.pe/nueva",
        ...Array.from({ length: 150 }, (_, i) => `https://x.pe/${i}`),
      ];
      const r = await call("/known", { refs });
      expect(r.status).toBe(200);
      expect(new Set(r.body.known)).toEqual(new Set(refs.slice(0, 3)));
    });

    test("a deleted ref is not harvested again", async () => {
      await setup();
      await db.insert(documentExclusions).values({
        ref: "https://diario.pe/borrada",
        deletedBy: "ana@example.org",
      });
      const r = await call(
        "/documents",
        note({ ref: "https://diario.pe/borrada" }),
      );
      expect(r.status).toBe(422);
    });

    test("bad bodies and unknown domains are refused", async () => {
      await setup();
      expect(
        (await call("/documents", note({ ref: "closed:abc" }))).status,
      ).toBe(400);
      expect((await call("/documents", note({ domain: "nada" }))).status).toBe(
        422,
      );
    });
  });
}

harvestSuite("bun:sqlite", sqliteDb);
harvestSuite("D1", d1Db);

describe("planHarvest", () => {
  test("persons stay when persons are on, and types follow parents", async () => {
    const db = await sqliteDb();
    const config = testConfig();
    await fixture(db, config);
    const rules = await domainRules(db, "crimen-organizado");
    const plan = planHarvest(rules, true, {
      mentions: [
        { name: "Juan", type: "person", excerpt: "" },
        { name: "Los Pulpos", type: "organization", excerpt: "x".repeat(900) },
        { name: "Cobro en Trujillo", type: "extorsion", excerpt: "" },
      ],
      claims: [
        {
          subject: 0,
          object: 1,
          type: "LEADS",
          confidence: "prensa",
          excerpt: "",
        },
        {
          subject: 1,
          object: 2,
          type: "EXECUTES",
          confidence: "judicial",
          excerpt: "",
        },
        {
          subject: 1,
          object: 2,
          type: "EXECUTES",
          confidence: "rumor",
          excerpt: "",
        },
        {
          subject: 1,
          object: 9,
          type: "EXECUTES",
          confidence: "prensa",
          excerpt: "",
        },
      ],
    });
    expect(plan.mentions.length).toBe(3);
    expect(plan.mentions[1]!.excerpt.length).toBe(500);
    expect(plan.claims.map((c) => c.type)).toEqual(["LEADS", "EXECUTES"]);
    expect(plan.dropped).toEqual([
      "claim 2: unknown confidence rumor",
      "claim 3: names a dropped or missing mention",
    ]);
  });
});
