import {
  and,
  desc,
  eq,
  getTableColumns,
  inArray,
  like,
  or,
  sql,
} from "drizzle-orm";
import { strToU8, zipSync } from "fflate";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";

import { sessionRoutes, userRoutes } from "./account-api.ts";
import { auth, requireRole, type AppEnv } from "./auth.ts";
import type { Config } from "./config.ts";
import { filteredGraph, graphStats } from "./graph.ts";
import { harvestRoutes } from "./harvest.ts";
import { recomputeLayout } from "./layout.ts";
import { networkWorkbook } from "./network-sheet.ts";
import { createReviewApi } from "./review-api.ts";
import type { AppDatabase } from "./db/index.ts";
import {
  aliases,
  confidenceLevels,
  documents,
  documentDomains,
  domainNodeTypes,
  edgeEvidence,
  edges,
  edgeTypes,
  nodes,
  nodeTypes,
} from "./db/schema.ts";
import { domainList, inDomain, splitDomains } from "./node-domains.ts";
import { edgeConfidence, insertNode, RuleError } from "./rules.ts";
import { seriesRoutes, type SeriesStore } from "./series.ts";
import { sourceRoutes } from "./sources.ts";
import { viewRoutes } from "./views.ts";

type Env = AppEnv;

export function createApi(
  db: AppDatabase,
  config: Config,
  series?: SeriesStore,
): Hono<Env> {
  const api = new Hono<Env>();

  // Hono runs handlers in the order they are added, so the routes added
  // before auth answer without a session. The series are aggregates of open
  // data, and the public Mapa reads them.
  api.route("/auth", sessionRoutes(db));
  api.route("/harvest", harvestRoutes(db, config));
  api.route("/series", seriesRoutes(series));

  api.use("/*", auth(db, config));
  api.use("/*", requireRole("reader"));

  api.route("/users", userRoutes(db));
  api.route("/sources", sourceRoutes(db));
  api.route("/views", viewRoutes(db));

  api.get("/me", (c) => c.json({ user: c.get("user"), mode: config.mode }));

  api.get("/catalogs", async (c) => {
    const domain = c.req.query("domain");
    const cond = domain ? eq(domainNodeTypes.domain, domain) : undefined;
    const condE = domain ? eq(edgeTypes.domain, domain) : undefined;
    const condC = domain ? eq(confidenceLevels.domain, domain) : undefined;
    const [nt, et, cl] = await Promise.all([
      db
        .select({
          domain: domainNodeTypes.domain,
          ...getTableColumns(nodeTypes),
        })
        .from(domainNodeTypes)
        .innerJoin(nodeTypes, eq(nodeTypes.code, domainNodeTypes.code))
        .where(cond),
      db.select().from(edgeTypes).where(condE),
      db
        .select()
        .from(confidenceLevels)
        .where(condC)
        .orderBy(confidenceLevels.rank),
    ]);
    return c.json({
      node_types: nt,
      edge_types: et,
      confidence_levels: cl,
    });
  });

  api.get("/nodes", async (c) => {
    const q = c.req.query();
    const conds = [];
    if (q.domain) conds.push(inDomain(nodes.id, q.domain));
    if (q.type) conds.push(eq(nodes.type, q.type));
    if (q.departamento) conds.push(eq(nodes.departamento, q.departamento));
    if (q.q) {
      conds.push(
        or(
          like(nodes.name, `%${q.q}%`),
          sql`exists (select 1 from aliases a
            where a.node_id = ${nodes.id} and a.alias like ${`%${q.q}%`})`,
        ),
      );
    }
    if (q.from || q.to) {
      const bounds = [
        q.from ? sql`and na.value >= ${q.from}` : sql``,
        q.to ? sql`and na.value <= ${q.to}` : sql``,
      ];
      conds.push(
        sql`exists (select 1 from node_attributes na
          where na.node_id = ${nodes.id} and na.key = 'date' ${sql.join(bounds, sql` `)})`,
      );
    }
    if (q.confidence) {
      const level = await db
        .select({ rank: confidenceLevels.rank })
        .from(confidenceLevels)
        .where(
          and(
            eq(confidenceLevels.code, q.confidence),
            q.domain ? eq(confidenceLevels.domain, q.domain) : undefined,
          ),
        )
        .limit(1)
        .get();
      if (!level) {
        return c.json({ error: "unknown_confidence" }, 400);
      }
      conds.push(
        sql`exists (
          select 1 from edges e
          join edge_evidence ee on ee.edge_id = e.id
          join confidence_levels cl
            on cl.domain = ee.confidence_domain and cl.code = ee.confidence
          where (e.source_id = ${nodes.id} or e.target_id = ${nodes.id})
            and cl.rank <= ${level.rank}
        )`,
      );
    }
    const rows = await db
      .select({
        id: nodes.id,
        name: nodes.name,
        type: nodes.type,
        departamento: nodes.departamento,
        ubigeo: nodes.ubigeo,
      })
      .from(nodes)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(nodes.name)
      .limit(500);
    return c.json({ nodes: rows });
  });

  api.get("/nodes/:id", async (c) => {
    const id = Number(c.req.param("id"));
    const hops = Math.min(2, Math.max(1, Number(c.req.query("hops") ?? 1)));
    const row = await db
      .select({ ...getTableColumns(nodes), domains: domainList(nodes.id) })
      .from(nodes)
      .where(eq(nodes.id, id))
      .get();
    if (!row) return c.json({ error: "not_found" }, 404);
    const node = { ...row, domains: splitDomains(row.domains) };

    const [nodeAliases, nodeAttributes] = await Promise.all([
      db.select().from(aliases).where(eq(aliases.nodeId, id)),
      db.query.nodeAttributes.findMany({
        where: (t, { eq: e }) => e(t.nodeId, id),
      }),
    ]);

    const seen = new Set<number>([id]);
    let frontier = [id];
    const foundEdges: (typeof edges.$inferSelect)[] = [];
    const edgeIds = new Set<number>();
    for (let h = 0; h < hops; h++) {
      if (frontier.length === 0) break;
      const es = await db
        .select()
        .from(edges)
        .where(
          or(
            inArray(edges.sourceId, frontier),
            inArray(edges.targetId, frontier),
          ),
        );
      const next = new Set<number>();
      for (const e of es) {
        if (!edgeIds.has(e.id)) {
          edgeIds.add(e.id);
          foundEdges.push(e);
        }
        for (const end of [e.sourceId, e.targetId]) {
          if (!seen.has(end)) next.add(end);
        }
      }
      for (const n of next) seen.add(n);
      frontier = [...next];
    }

    const otherIds = [...seen].filter((x) => x !== id);
    const neighbours = otherIds.length
      ? await db.select().from(nodes).where(inArray(nodes.id, otherIds))
      : [];

    const ev =
      foundEdges.length === 0
        ? []
        : await db
            .select({
              edgeId: edgeEvidence.edgeId,
              documentId: documents.id,
              ref: documents.ref,
              outlet: documents.outlet,
              published: documents.published,
              title: documents.title,
              summary: documents.summary,
              restricted: documents.restricted,
              confidence: edgeEvidence.confidence,
              reviewed: edgeEvidence.reviewed,
              excerpt: edgeEvidence.excerpt,
            })
            .from(edgeEvidence)
            .innerJoin(documents, eq(documents.id, edgeEvidence.documentId))
            .where(inArray(edgeEvidence.edgeId, [...edgeIds]));

    const out = await Promise.all(
      foundEdges.map(async (e) => ({
        ...e,
        confidence: await edgeConfidence(db, e.id),
        evidence: ev.filter((x) => x.edgeId === e.id),
      })),
    );

    return c.json({
      node: { ...node, aliases: nodeAliases, attributes: nodeAttributes },
      nodes: neighbours,
      edges: out,
    });
  });

  api.get("/documents", async (c) => {
    const q = c.req.query();
    const conds = [];
    if (q.domain)
      conds.push(
        sql`(${documents.domain} = ${q.domain} or exists (select 1 from document_domains dd where dd.document_id = ${documents.id} and dd.domain = ${q.domain}))`,
      );
    if (q.from) conds.push(sql`${documents.published} >= ${q.from}`);
    if (q.to) conds.push(sql`${documents.published} <= ${q.to}`);
    const rows = await db
      .select({
        id: documents.id,
        ref: documents.ref,
        outlet: documents.outlet,
        published: documents.published,
        title: documents.title,
        summary: documents.summary,
        domain: documents.domain,
        restricted: documents.restricted,
      })
      .from(documents)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(documents.published))
      .limit(500);
    return c.json({ documents: rows });
  });

  api.get("/graph", async (c) => {
    const q = c.req.query();
    const result = await filteredGraph(db, {
      domain: q.domain,
      type: q.type,
      departamento: q.departamento,
      confidence: q.confidence,
      from: q.from,
      to: q.to,
      hops: Math.min(2, Math.max(0, Number(q.hops ?? 1))),
    });
    if ("error" in result) return c.json({ error: result.error }, 400);
    return c.json(result);
  });

  api.get("/stats", async (c) => c.json(await graphStats(db)));

  api.post("/layout/recompute", requireRole("admin"), async (c) =>
    c.json(await recomputeLayout(db)),
  );

  api.get("/documents/:id", async (c) => {
    const id = Number(c.req.param("id"));
    const doc = await db
      .select()
      .from(documents)
      .where(eq(documents.id, id))
      .get();
    if (!doc) return c.json({ error: "not_found" }, 404);
    const { text, ...meta } = doc;
    return c.json({
      document: { ...meta, text: doc.restricted ? text : null },
    });
  });

  api.get("/export.zip", async () => {
    const [nodeRows, aliasRows, edgeRows, evidenceRows, docRows, domainRows] =
      await Promise.all([
        db.select().from(nodes).orderBy(nodes.id),
        db.select().from(aliases).orderBy(aliases.id),
        db.select().from(edges).orderBy(edges.id),
        db.select().from(edgeEvidence).orderBy(edgeEvidence.id),
        db
          .select({
            id: documents.id,
            ref: documents.ref,
            outlet: documents.outlet,
            published: documents.published,
            title: documents.title,
            summary: documents.summary,
            domain: documents.domain,
            restricted: documents.restricted,
          })
          .from(documents)
          .orderBy(documents.id),
        db.select().from(documentDomains),
      ]);

    const domainKeys = new Set(
      domainRows.map((row) => `${row.documentId}\0${row.domain}`),
    );
    const allDomains = [...domainRows];
    for (const row of docRows) {
      if (!domainKeys.has(`${row.id}\0${row.domain}`))
        allDomains.push({ documentId: row.id, domain: row.domain });
    }
    const zip = zipSync({
      "nodes.csv": strToU8(toCsv(nodeRows)),
      "aliases.csv": strToU8(toCsv(aliasRows)),
      "edges.csv": strToU8(toCsv(edgeRows)),
      "edge_evidence.csv": strToU8(toCsv(evidenceRows)),
      "documents.csv": strToU8(toCsv(docRows)),
      "document_domains.csv": strToU8(toCsv(allDomains)),
    });
    return new Response(zip as unknown as BodyInit, {
      headers: {
        "content-type": "application/zip",
        "content-disposition": 'attachment; filename="observatorio-export.zip"',
      },
    });
  });

  api.get("/export.xlsx", async () => {
    const book = await networkWorkbook(db);
    return new Response(book as unknown as BodyInit, {
      headers: {
        "content-type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": 'attachment; filename="observatorio-red.xlsx"',
      },
    });
  });

  const createNodeSchema = z.object({
    name: z.string().min(1),
    type: z.string().min(1),
    departamento: z.string().optional(),
    ubigeo: z.string().optional(),
    notes: z.string().optional(),
    aliases: z.array(z.string()).optional(),
  });

  api.post("/nodes", requireRole("analyst"), async (c) => {
    const body = createNodeSchema.safeParse(await c.req.json());
    if (!body.success) {
      return c.json({ error: "invalid_body", detail: body.error.issues }, 400);
    }
    try {
      const id = await insertNode(db, config, body.data);
      return c.json({ id }, 201);
    } catch (err) {
      if (err instanceof RuleError) {
        return c.json({ error: err.code, message: err.message }, 422);
      }
      throw err;
    }
  });

  api.route("/review", createReviewApi(db, config));

  api.onError((err, c) => {
    if (err instanceof HTTPException) return err.getResponse();
    if (err instanceof RuleError) {
      return c.json({ error: err.code, message: err.message }, 422);
    }
    console.error(err);
    return c.json({ error: "internal" }, 500);
  });

  return api;
}

export function createApp(
  db: AppDatabase,
  config: Config,
  series?: SeriesStore,
): Hono<Env> {
  const app = new Hono<Env>();
  app.route("/api/v1", createApi(db, config, series));
  return app;
}

function toCsv(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0]!);
  const cell = (v: unknown): string => {
    if (v === null || v === undefined) return "";
    let s = typeof v === "object" ? JSON.stringify(v) : String(v);
    if (/^[=+\-@\t]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const lines = [headers.join(",")];
  for (const row of rows)
    lines.push(headers.map((h) => cell(row[h])).join(","));
  return `${lines.join("\n")}\n`;
}
