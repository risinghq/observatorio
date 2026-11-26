import { and, eq, inArray, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { bearerAuth } from "hono/bearer-auth";
import { z } from "zod";

import type { Config } from "./config.ts";
import type { AppDatabase } from "./db/index.ts";
import {
  aliases,
  claims,
  confidenceLevels,
  documentExclusions,
  documentDomains,
  domainNodeTypes,
  harvestOutcomes,
  documents,
  edges,
  edgeTypes,
  harvestSkips,
  mentions,
  nodeDistinct,
  nodes,
  nodeTypes,
  reviewLog,
} from "./db/schema.ts";
import {
  mergeNodes,
  resolveDocument,
  unresolvedDocuments,
  type Resolution,
} from "./review.ts";
import { getOrCreateDocument, RuleError } from "./rules.ts";
import { harvestSources } from "./sources.ts";

const ACTOR = "harvest";
const EXCERPT_MAX = 500;

const mentionInput = z.object({
  name: z.string().trim().min(1).max(200),
  type: z.string().min(1),
  excerpt: z.string().default(""),
});

const claimInput = z.object({
  subject: z.number().int().min(0),
  object: z.number().int().min(0),
  type: z.string().min(1),
  confidence: z.string().min(1),
  excerpt: z.string().default(""),
});

export const harvestDocument = z.object({
  ref: z.url({ protocol: /^https?$/ }),
  outlet: z.string().min(1).max(200),
  published: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  title: z.string().trim().min(1).max(500),
  summary: z.string().trim().min(1).max(2000),
  domain: z.string().min(1),
  mentions: z.array(mentionInput).max(100),
  claims: z.array(claimInput).max(200),
});

export type HarvestDocument = z.infer<typeof harvestDocument>;
type MentionInput = z.infer<typeof mentionInput>;
type ClaimInput = z.infer<typeof claimInput>;

export type HarvestPlan = {
  mentions: MentionInput[];
  claims: ClaimInput[];
  dropped: string[];
};

export type DomainRules = {
  types: Map<string, { parent: string | null; isPerson: boolean }>;
  edges: Map<string, { source: string[]; target: string[] }>;
  confidences: Set<string>;
};

export async function domainRules(db: AppDatabase, domain: string) {
  const [nt, et, cl] = await Promise.all([
    db
      .select({
        code: nodeTypes.code,
        parent: nodeTypes.parent,
        isPerson: nodeTypes.isPerson,
      })
      .from(domainNodeTypes)
      .innerJoin(nodeTypes, eq(nodeTypes.code, domainNodeTypes.code))
      .where(eq(domainNodeTypes.domain, domain)),
    db.select().from(edgeTypes).where(eq(edgeTypes.domain, domain)),
    db
      .select({ code: confidenceLevels.code })
      .from(confidenceLevels)
      .where(eq(confidenceLevels.domain, domain)),
  ]);
  if (nt.length === 0) {
    throw new RuleError("unknown_domain", `domain ${domain} has no catalog`);
  }
  return {
    types: new Map(
      nt.map((t) => [t.code, { parent: t.parent, isPerson: t.isPerson }]),
    ),
    edges: new Map(
      et.map((e) => [e.code, { source: e.sourceTypes, target: e.targetTypes }]),
    ),
    confidences: new Set(cl.map((c) => c.code)),
  } satisfies DomainRules;
}

function ancestors(rules: DomainRules, code: string): Set<string> {
  const seen = new Set<string>([code]);
  let parent = rules.types.get(code)?.parent;
  while (parent && !seen.has(parent)) {
    seen.add(parent);
    parent = rules.types.get(parent)?.parent;
  }
  return seen;
}

function allowed(rules: DomainRules, type: string, list: string[]): boolean {
  const a = ancestors(rules, type);
  return list.some((t) => a.has(t));
}

function clip(s: string): string {
  const t = s.trim();
  return t.length > EXCERPT_MAX ? `${t.slice(0, EXCERPT_MAX - 1)}…` : t;
}

/**
 * Keeps the mentions and claims the domain's catalog allows and says why it
 * dropped the rest. A person is dropped when persons are off, and so is every
 * claim that names one. Repeated mentions of one name and type become one.
 */
export function planHarvest(
  rules: DomainRules,
  allowPersons: boolean,
  input: Pick<HarvestDocument, "mentions" | "claims">,
): HarvestPlan {
  const dropped: string[] = [];
  const kept: MentionInput[] = [];
  const index = new Map<number, number>();
  const byKey = new Map<string, number>();
  input.mentions.forEach((m, i) => {
    const type = rules.types.get(m.type);
    if (!type) {
      dropped.push(`mention ${i}: unknown type ${m.type}`);
      return;
    }
    if (type.isPerson && !allowPersons) {
      dropped.push(`mention ${i}: persons are off`);
      return;
    }
    const key = `${m.type}\0${m.name.toLowerCase()}`;
    const seen = byKey.get(key);
    if (seen !== undefined) {
      index.set(i, seen);
      return;
    }
    byKey.set(key, kept.length);
    index.set(i, kept.length);
    kept.push({ ...m, excerpt: clip(m.excerpt) });
  });

  const keptClaims: ClaimInput[] = [];
  const claimKeys = new Set<string>();
  input.claims.forEach((c, i) => {
    const subject = index.get(c.subject);
    const object = index.get(c.object);
    const edge = rules.edges.get(c.type);
    if (subject === undefined || object === undefined) {
      dropped.push(`claim ${i}: names a dropped or missing mention`);
    } else if (!edge) {
      dropped.push(`claim ${i}: unknown type ${c.type}`);
    } else if (!rules.confidences.has(c.confidence)) {
      dropped.push(`claim ${i}: unknown confidence ${c.confidence}`);
    } else if (
      !allowed(rules, kept[subject]!.type, edge.source) ||
      !allowed(rules, kept[object]!.type, edge.target)
    ) {
      dropped.push(
        `claim ${i}: ${c.type} does not allow ${kept[subject]!.type} -> ${kept[object]!.type}`,
      );
    } else {
      const key = `${subject}:${c.type}:${object}`;
      if (claimKeys.has(key)) return;
      claimKeys.add(key);
      keptClaims.push({ ...c, subject, object, excerpt: clip(c.excerpt) });
    }
  });
  return { mentions: kept, claims: keptClaims, dropped };
}

export async function storeHarvest(
  db: AppDatabase,
  config: Config,
  input: HarvestDocument,
): Promise<{
  documentId: number;
  mentions: number;
  claims: number;
  dropped: string[];
}> {
  const plan = planHarvest(
    await domainRules(db, input.domain),
    config.allowPersons,
    input,
  );
  const existing = await db
    .select()
    .from(harvestOutcomes)
    .where(
      and(
        eq(harvestOutcomes.ref, input.ref),
        eq(harvestOutcomes.domain, input.domain),
      ),
    )
    .get();
  if (existing)
    throw new RuleError(
      "already_harvested",
      `${input.ref} is already processed for ${input.domain}`,
    );
  const documentId = await getOrCreateDocument(db, {
    ref: input.ref,
    outlet: input.outlet,
    published: input.published,
    title: input.title,
    summary: input.summary,
    domain: input.domain,
  });
  const ops = [
    db
      .insert(harvestOutcomes)
      .values({ ref: input.ref, domain: input.domain, status: "stored" }),
    db
      .insert(documentDomains)
      .values({ documentId, domain: input.domain })
      .onConflictDoNothing(),
    ...plan.mentions.map((m) =>
      db.insert(mentions).values({
        documentId,
        domain: input.domain,
        proposedName: m.name,
        proposedType: m.type,
        excerpt: m.excerpt,
      }),
    ),
    ...plan.claims.map((c) => {
      const subject = plan.mentions[c.subject]!;
      const object = plan.mentions[c.object]!;
      const mentionId = (m: MentionInput) =>
        sql<number>`(select id from mentions where document_id = ${documentId} and domain = ${input.domain} and proposed_name = ${m.name} and proposed_type = ${m.type} limit 1)`;
      return db.insert(claims).values({
        documentId,
        subjectMentionId: mentionId(subject),
        objectMentionId: mentionId(object),
        typeDomain: input.domain,
        type: c.type,
        confidence: c.confidence,
        excerpt: c.excerpt,
      });
    }),
    db.insert(reviewLog).values({
      actor: ACTOR,
      action: "document.harvest",
      objectType: "document",
      objectId: String(documentId),
      detail: JSON.stringify({ dropped: plan.dropped }),
    }),
  ];
  await db.batch(ops as [(typeof ops)[number], ...typeof ops]);
  return {
    documentId,
    mentions: plan.mentions.length,
    claims: plan.claims.length,
    dropped: plan.dropped,
  };
}

/**
 * The machine pass over a story just stored. The story is already in, so a
 * failure here must not fail the request: a retry would meet
 * already_harvested, and POST /resolve settles the story later.
 */
async function resolveStored(
  db: AppDatabase,
  config: Config,
  documentId: number,
  domain: string,
): Promise<Resolution | null> {
  try {
    return await resolveDocument(db, config, ACTOR, documentId, domain);
  } catch (err) {
    console.error("resolve failed", documentId, err);
    return null;
  }
}

// D1 binds at most 100 parameters in one statement.
const CHUNK = 90;

/** The refs the harvest has already stored, skipped, or seen deleted. */
export async function knownRefs(
  db: AppDatabase,
  refs: string[],
): Promise<string[]> {
  const known = new Set<string>();
  for (let i = 0; i < refs.length; i += CHUNK) {
    const part = refs.slice(i, i + CHUNK);
    const rows = await Promise.all([
      db
        .select({ ref: documents.ref })
        .from(documents)
        .where(inArray(documents.ref, part)),
      db
        .select({ ref: harvestSkips.ref })
        .from(harvestSkips)
        .where(inArray(harvestSkips.ref, part)),
      db
        .select({ ref: harvestOutcomes.ref })
        .from(harvestOutcomes)
        .where(inArray(harvestOutcomes.ref, part)),
      db
        .select({ ref: documentExclusions.ref })
        .from(documentExclusions)
        .where(inArray(documentExclusions.ref, part)),
    ]);
    for (const r of rows.flat()) known.add(r.ref);
  }
  return [...known];
}

/**
 * The machine routes the harvest script calls. They answer only to the
 * HARVEST_TOKEN bearer, and do not exist when the token is unset.
 */
export function harvestRoutes(db: AppDatabase, config: Config): Hono {
  const api = new Hono();
  const token = config.harvestToken;
  if (!token) {
    api.all("/*", (c) => c.json({ error: "not_found" }, 404));
    return api;
  }
  api.use("/*", bearerAuth({ token }));

  api.get("/setup", (c) => c.json({ allowPersons: config.allowPersons }));

  api.get("/sources", async (c) => {
    const backfill = c.req.query("backfill") === "1";
    const rows = await harvestSources(db, backfill);
    return c.json({
      sources: rows.map(({ outlet, url }) => ({ outlet, url })),
    });
  });

  api.post("/known", async (c) => {
    const body = z
      .object({ refs: z.array(z.string()).max(2000) })
      .safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    return c.json({ known: await knownRefs(db, body.data.refs) });
  });

  api.post("/known-domains", async (c) => {
    const body = z
      .object({ refs: z.array(z.string()).max(2000) })
      .safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    const outcomes: { ref: string; domain: string }[] = [];
    const excluded: string[] = [];
    for (let i = 0; i < body.data.refs.length; i += CHUNK) {
      const refs = body.data.refs.slice(i, i + CHUNK);
      outcomes.push(
        ...(await db
          .select({ ref: harvestOutcomes.ref, domain: harvestOutcomes.domain })
          .from(harvestOutcomes)
          .where(inArray(harvestOutcomes.ref, refs))),
      );
      excluded.push(
        ...(
          await db
            .select({ ref: documentExclusions.ref })
            .from(documentExclusions)
            .where(inArray(documentExclusions.ref, refs))
        ).map((x) => x.ref),
      );
    }
    for (let i = 0; i < body.data.refs.length; i += CHUNK) {
      const refs = body.data.refs.slice(i, i + CHUNK);
      const legacy = await db
        .select({ ref: harvestSkips.ref, reason: harvestSkips.reason })
        .from(harvestSkips)
        .where(inArray(harvestSkips.ref, refs));
      for (const row of legacy) {
        if (row.reason.startsWith("off ") && row.reason.length > 4)
          outcomes.push({ ref: row.ref, domain: row.reason.slice(4) });
        else excluded.push(row.ref);
      }
    }
    return c.json({ outcomes, excluded });
  });

  api.post("/skip", async (c) => {
    const body = z
      .object({
        ref: z.string().min(1),
        reason: z.string().min(1).max(200),
        domain: z.string().min(1).optional(),
      })
      .safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    const domain =
      body.data.domain ??
      (body.data.reason.startsWith("off ") ? body.data.reason.slice(4) : "");
    if (domain) {
      await db
        .insert(harvestOutcomes)
        .values({
          ref: body.data.ref,
          domain,
          status: "skipped",
        })
        .onConflictDoNothing();
    } else {
      await db.insert(harvestSkips).values(body.data).onConflictDoNothing();
    }
    return c.json({ ok: true });
  });

  api.post("/resolve", async (c) => {
    const body = z
      .object({
        domain: z.string().min(1),
        after: z.number().int().min(0).default(0),
        limit: z.number().int().min(1).max(50).default(20),
      })
      .safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    const { domain, after, limit } = body.data;
    const ids = await unresolvedDocuments(db, domain, after, limit);
    const total: Resolution = { linked: 0, created: 0, facts: 0, left: 0 };
    for (const id of ids) {
      const r = await resolveDocument(db, config, ACTOR, id, domain);
      for (const k of Object.keys(total) as (keyof Resolution)[])
        total[k] += r[k];
    }
    return c.json({
      documents: ids.length,
      next: ids.at(-1) ?? null,
      ...total,
    });
  });

  // The dedupe script reads the whole network through these three routes.
  api.get("/nodes", async (c) => {
    const query = z
      .object({
        after: z.coerce.number().int().min(0).default(0),
        limit: z.coerce.number().int().min(1).max(1000).default(1000),
      })
      .safeParse(c.req.query());
    if (!query.success) return c.json({ error: "invalid_query" }, 400);
    const { after, limit } = query.data;
    const page = await db
      .select({ id: nodes.id, name: nodes.name, type: nodes.type })
      .from(nodes)
      .where(sql`${nodes.id} > ${after}`)
      .orderBy(nodes.id)
      .limit(limit);
    // Aliases and edge counts come in range-bounded queries: an IN list of
    // ids would spend one bound parameter per node against D1's 100 limit.
    const last = page.at(-1)?.id ?? after;
    const [aliasRows, edgeRows] =
      page.length === 0
        ? [[], []]
        : await Promise.all([
            db
              .select({ nodeId: aliases.nodeId, alias: aliases.alias })
              .from(aliases)
              .where(
                and(
                  sql`${aliases.nodeId} > ${after}`,
                  sql`${aliases.nodeId} <= ${last}`,
                ),
              ),
            db
              .select({ sourceId: edges.sourceId, targetId: edges.targetId })
              .from(edges)
              .where(
                or(
                  and(
                    sql`${edges.sourceId} > ${after}`,
                    sql`${edges.sourceId} <= ${last}`,
                  ),
                  and(
                    sql`${edges.targetId} > ${after}`,
                    sql`${edges.targetId} <= ${last}`,
                  ),
                ),
              ),
          ]);
    const aliasOf = new Map<number, string[]>();
    for (const a of aliasRows) {
      (aliasOf.get(a.nodeId) ?? aliasOf.set(a.nodeId, []).get(a.nodeId)!).push(
        a.alias,
      );
    }
    const edgeCount = new Map<number, number>();
    const ids = new Set(page.map((n) => n.id));
    for (const e of edgeRows) {
      if (ids.has(e.sourceId))
        edgeCount.set(e.sourceId, (edgeCount.get(e.sourceId) ?? 0) + 1);
      if (e.targetId !== e.sourceId && ids.has(e.targetId))
        edgeCount.set(e.targetId, (edgeCount.get(e.targetId) ?? 0) + 1);
    }
    return c.json({
      nodes: page.map((n) => ({
        ...n,
        aliases: aliasOf.get(n.id) ?? [],
        edges: edgeCount.get(n.id) ?? 0,
      })),
      next: page.length === limit ? page.at(-1)!.id : null,
    });
  });

  api.get("/distinct", async (c) => {
    const rows = await db
      .select({ a: nodeDistinct.aId, b: nodeDistinct.bId })
      .from(nodeDistinct)
      .orderBy(nodeDistinct.aId, nodeDistinct.bId);
    return c.json({ pairs: rows.map((r) => [r.a, r.b]) });
  });

  api.post("/distinct", async (c) => {
    const body = z
      .object({
        pairs: z
          .array(z.tuple([z.number().int(), z.number().int()]))
          .min(1)
          .max(200),
      })
      .safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    if (body.data.pairs.some(([a, b]) => a === b)) {
      return c.json({ error: "same_node" }, 400);
    }
    // A concurrent merge may have deleted a node of a pair; that pair is moot.
    const ids = [...new Set(body.data.pairs.flat())];
    const live = new Set<number>();
    for (let i = 0; i < ids.length; i += CHUNK) {
      const rows = await db
        .select({ id: nodes.id })
        .from(nodes)
        .where(inArray(nodes.id, ids.slice(i, i + CHUNK)));
      for (const r of rows) live.add(r.id);
    }
    const pairs = body.data.pairs
      .filter(([a, b]) => live.has(a) && live.has(b))
      .map(([a, b]) => (a < b ? { aId: a, bId: b } : { aId: b, bId: a }));
    for (let i = 0; i < pairs.length; i += 45) {
      await db
        .insert(nodeDistinct)
        .values(pairs.slice(i, i + 45))
        .onConflictDoNothing();
    }
    return c.json({ ok: true, stored: pairs.length });
  });

  api.post("/merge", async (c) => {
    const body = z
      .object({
        survivor: z.number().int().min(0),
        merged: z.array(z.number().int().min(0)).min(1).max(50),
      })
      .safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    let merged = 0;
    try {
      for (const id of body.data.merged) {
        await mergeNodes(db, ACTOR, id, body.data.survivor);
        merged++;
      }
    } catch (err) {
      if (err instanceof RuleError) {
        return c.json({ error: err.code, message: err.message }, 400);
      }
      throw err;
    }
    return c.json({ merged });
  });

  api.post("/documents", async (c) => {
    const body = harvestDocument.safeParse(await c.req.json());
    if (!body.success) {
      return c.json({ error: "invalid_body", detail: body.error.issues }, 400);
    }
    try {
      const stored = await storeHarvest(db, config, body.data);
      const resolution = await resolveStored(
        db,
        config,
        stored.documentId,
        body.data.domain,
      );
      return c.json({ ...stored, resolution }, 201);
    } catch (err) {
      if (err instanceof RuleError) {
        const status = err.code === "already_harvested" ? 409 : 422;
        return c.json({ error: err.code, message: err.message }, status);
      }
      throw err;
    }
  });

  return api;
}
