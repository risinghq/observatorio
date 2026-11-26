import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { BunSqliteD1 } from "../src/db/bun-d1.ts";
import { applyMigrations, migrations } from "../src/db/migrations.ts";

import { eq } from "drizzle-orm";
import { unzipSync, strFromU8 } from "fflate";

import { createApp } from "../src/api.ts";
import type { AppDatabase } from "../src/db/index.ts";
import {
  claims,
  documentExclusions,
  mentions,
  nodes,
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

    test("a document lands without persons or bad claims, as unreviewed facts", async () => {
      await setup();
      const r = await call("/documents", note());
      expect(r.status).toBe(201);
      expect(r.body.mentions).toBe(2);
      expect(r.body.claims).toBe(1);
      expect(r.body.dropped.length).toBe(3);
      expect(r.body.resolution).toEqual({
        linked: 0,
        created: 2,
        facts: 1,
        left: 0,
      });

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
      expect(cs[0]!.status).toBe("confirmed");
      expect(ms.every((m) => m.status === "linked")).toBe(true);

      const queue = await app.fetch(
        new Request("http://t/api/v1/review/evidence"),
      );
      const [fact, ...rest] = ((await queue.json()) as any).evidence;
      expect(rest).toEqual([]);
      expect(fact).toMatchObject({
        sourceName: "Los Pulpos",
        targetName: "Trujillo",
        confidence: "hipotesis",
        suggested: "prensa",
      });

      expect((await call("/documents", note())).status).toBe(409);
    });

    test("one story can be reviewed in two domains", async () => {
      await setup();
      const first = await call("/documents", note());
      const second = await call(
        "/documents",
        note({
          domain: "social",
          mentions: [{ name: "Sindicato", type: "organization", excerpt: "" }],
          claims: [],
        }),
      );
      expect(first.status).toBe(201);
      expect(second.status).toBe(201);
      expect(second.body.documentId).toBe(first.body.documentId);
      const state = await call("/known-domains", { refs: [note().ref] });
      expect(new Set(state.body.outcomes.map((x: any) => x.domain))).toEqual(
        new Set(["social", "crimen-organizado"]),
      );
      expect(
        (
          await call(
            "/documents",
            note({ domain: "social", mentions: [], claims: [] }),
          )
        ).status,
      ).toBe(409);
      const queue = await app.fetch(
        new Request("http://t/api/v1/review/mentions"),
      );
      const entries = ((await queue.json()) as any).mentions;
      expect(
        entries.find((m: any) => m.proposedName === "Sindicato")?.domain,
      ).toBe("social");
      const view = await app.fetch(
        new Request("http://t/api/v1/views/social/social"),
      );
      expect(view.status).toBe(200);
      const viewData = (await view.json()) as any;
      expect(viewData.figures.stories).toBeGreaterThanOrEqual(1);
      expect(viewData.figures.pending).toBeGreaterThanOrEqual(1);
      const zipped = await app.fetch(new Request("http://t/api/v1/export.zip"));
      const files = unzipSync(new Uint8Array(await zipped.arrayBuffer()));
      const domains = strFromU8(files["document_domains.csv"]!);
      expect(domains).toContain(`${first.body.documentId},social`);
      expect(domains).toContain(`${first.body.documentId},crimen-organizado`);
      const workbook = await app.fetch(
        new Request("http://t/api/v1/export.xlsx"),
      );
      const sheets = unzipSync(new Uint8Array(await workbook.arrayBuffer()));
      expect(strFromU8(sheets["xl/worksheets/sheet4.xml"]!)).toContain(
        "Crimen organizado, Social",
      );
      const socialMention = entries.find(
        (m: any) => m.proposedName === "Sindicato",
      );
      const review = await app.fetch(
        new Request("http://t/api/v1/review/mentions/create", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ids: [socialMention.id],
            type: "organization",
          }),
        }),
      );
      expect(review.status).toBe(200);
      const result = (await review.json()) as any;
      expect(result.failed).toEqual([]);
    });

    test("a skip in one domain does not hide another", async () => {
      await setup();
      const ref = "https://diario.pe/caso";
      await call("/skip", { ref, domain: "social", reason: "off social" });
      const state = await call("/known-domains", { refs: [ref] });
      expect(state.body.outcomes).toContainEqual({ ref, domain: "social" });
      expect(state.body.excluded).not.toContain(ref);
      expect((await call("/documents", note({ ref }))).status).toBe(201);
      expect(
        (
          await call(
            "/documents",
            note({ ref, domain: "social", mentions: [], claims: [] }),
          )
        ).status,
      ).toBe(409);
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

    test("nodes pages with next, aliases and edge counts", async () => {
      await setup();
      await call("/documents", note());
      const first = await call("/nodes?limit=2");
      expect(first.status).toBe(200);
      expect(first.body.nodes).toHaveLength(2);
      expect(first.body.next).toBe(first.body.nodes[1].id);
      const second = await call(`/nodes?after=${first.body.next}&limit=100`);
      expect(second.body.next).toBeNull();
      const all = [...first.body.nodes, ...second.body.nodes];
      const pulpos = all.find((n: any) => n.name === "Los Pulpos");
      const trujillo = all.find((n: any) => n.name === "Trujillo");
      expect(pulpos.aliases).toContain("Los Pulpos");
      expect(trujillo.edges).toBe(1);
      expect((await call("/nodes", undefined, null)).status).toBe(401);
    });

    test("distinct stores normalized pairs and refuses a self-pair", async () => {
      await setup();
      const ids = (await call("/nodes")).body.nodes.map((n: any) => n.id);
      const [a, b, c] = ids;
      expect((await call("/distinct", { pairs: [[a, a]] })).status).toBe(400);
      const r = await call("/distinct", {
        pairs: [
          [b, a],
          [a, b],
          [c, a],
        ],
      });
      expect(r.status).toBe(200);
      const got = await call("/distinct");
      expect(got.body.pairs).toEqual([
        [Math.min(a, b), Math.max(a, b)],
        [Math.min(a, c), Math.max(a, c)],
      ]);
      expect((await call("/distinct", undefined, null)).status).toBe(401);
    });

    test("distinct skips a pair whose node a merge deleted", async () => {
      await setup();
      const [a, b] = (await call("/nodes")).body.nodes.map((n: any) => n.id);
      const gone = Math.max(a, b) + 1000;
      const r = await call("/distinct", {
        pairs: [
          [a, gone],
          [a, b],
        ],
      });
      expect(r.status).toBe(200);
      expect(r.body.stored).toBe(1);
      expect((await call("/distinct")).body.pairs).toEqual([
        [Math.min(a, b), Math.max(a, b)],
      ]);
    });

    test("merge merges nodes and needs the token", async () => {
      await setup();
      await call("/documents", note());
      const all = (await call("/nodes")).body.nodes;
      const pulpos = all.find((n: any) => n.name === "Los Pulpos");
      const other = await db
        .insert(nodes)
        .values({ name: "Pulpos del Norte", type: "organization" })
        .returning({ id: nodes.id })
        .get();
      expect(
        (
          await call(
            "/merge",
            { survivor: pulpos.id, merged: [other!.id] },
            null,
          )
        ).status,
      ).toBe(401);
      const r = await call("/merge", {
        survivor: pulpos.id,
        merged: [other!.id],
      });
      expect(r.status).toBe(200);
      expect(r.body.merged).toBe(1);
      const after = (await call("/nodes")).body.nodes;
      expect(after.find((n: any) => n.id === other!.id)).toBeUndefined();
      const kept = after.find((n: any) => n.id === pulpos.id);
      expect(kept.aliases).toContain("Pulpos del Norte");
      expect(
        (await call("/merge", { survivor: pulpos.id, merged: [pulpos.id] }))
          .status,
      ).toBe(400);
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

test("migration preserves old stories, mentions and domain skips", async () => {
  const sqlite = new Database(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  sqlite.exec(
    "CREATE TABLE _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))",
  );
  const before = migrations.findIndex((m) => m.name === "0007_multi_domain");
  for (const migration of migrations.slice(0, before)) {
    for (const statement of migration.sql.split("--> statement-breakpoint")) {
      const sql = statement
        .replace(/--[^\n]*/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (sql) sqlite.exec(sql);
    }
    sqlite
      .query("INSERT INTO _migrations(name) VALUES (?)")
      .run(migration.name);
  }
  sqlite.exec(
    "INSERT INTO documents (id, ref, title, domain) VALUES (1, 'https://x.pe/one', 'Uno', 'social')",
  );
  sqlite.exec(
    "INSERT INTO mentions (document_id, proposed_name) VALUES (1, 'Sindicato')",
  );
  sqlite.exec(
    "INSERT INTO harvest_skips (ref, reason) VALUES ('https://x.pe/two', 'off legal')",
  );
  await applyMigrations(new BunSqliteD1(sqlite));
  expect(
    sqlite.query("SELECT document_id, domain FROM document_domains").all(),
  ).toEqual([{ document_id: 1, domain: "social" }]);
  expect(sqlite.query("SELECT domain FROM mentions").all()).toEqual([
    { domain: "social" },
  ]);
  expect(
    sqlite
      .query("SELECT ref, domain, status FROM harvest_outcomes ORDER BY ref")
      .all(),
  ).toEqual([
    { ref: "https://x.pe/one", domain: "social", status: "stored" },
    { ref: "https://x.pe/two", domain: "legal", status: "skipped" },
  ]);
});
