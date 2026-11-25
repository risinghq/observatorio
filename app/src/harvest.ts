import { and, eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { bearerAuth } from "hono/bearer-auth";
import { z } from "zod";

import type { Config } from "./config.ts";
import type { AppDatabase } from "./db/index.ts";
import {
  claims,
  confidenceLevels,
  documentExclusions,
  documentDomains,
  domainNodeTypes,
  harvestOutcomes,
  documents,
  edgeTypes,
  harvestSkips,
  mentions,
  nodeTypes,
  reviewLog,
} from "./db/schema.ts";
import {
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
