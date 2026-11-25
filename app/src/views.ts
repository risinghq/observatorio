import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { Hono } from "hono";

import type { AppEnv } from "./auth.ts";
import type { AppDatabase } from "./db/index.ts";
import {
  documents,
  domainNodeTypes,
  edges,
  nodes,
  nodeTypes,
  views,
} from "./db/schema.ts";
import { inDomain } from "./node-domains.ts";

const ACTORS = 8;
const RECENT = 6;
const WEEKS = 12;

/** The domain's node types that descend from `event`, `event` included. */
async function eventTypes(db: AppDatabase, domain: string): Promise<string[]> {
  const rows = await db
    .select({ code: nodeTypes.code, parent: nodeTypes.parent })
    .from(domainNodeTypes)
    .innerJoin(nodeTypes, eq(nodeTypes.code, domainNodeTypes.code))
    .where(eq(domainNodeTypes.domain, domain));
  const parent = new Map(rows.map((r) => [r.code, r.parent]));
  const isEvent = (code: string): boolean => {
    const seen = new Set<string>();
    for (let c: string | null | undefined = code; c; c = parent.get(c)) {
      if (c === "event") return true;
      if (seen.has(c)) return false;
      seen.add(c);
    }
    return false;
  };
  return rows.map((r) => r.code).filter(isEvent);
}

async function figures(db: AppDatabase, domain: string) {
  const one = async (q: Promise<{ c: number } | undefined>) =>
    (await q)?.c ?? 0;
  const [stories, pending, nodeCount, edgeCount] = await Promise.all([
    one(
      db
        .select({ c: count() })
        .from(documents)
        .where(
          sql`(${documents.domain} = ${domain} or exists (select 1 from document_domains dd where dd.document_id = ${documents.id} and dd.domain = ${domain}))`,
        )
        .get(),
    ),
    one(
      db
        .select({ c: count() })
        .from(documents)
        .where(
          and(
            sql`(${documents.domain} = ${domain} or exists (select 1 from document_domains dd where dd.document_id = ${documents.id} and dd.domain = ${domain}))`,
            sql`(exists (select 1 from mentions m where m.document_id = ${documents.id} and coalesce(m.domain, ${documents.domain}) = ${domain} and m.status = 'proposed')
              or exists (select 1 from claims c2 where c2.document_id = ${documents.id} and c2.type_domain = ${domain} and c2.status = 'proposed'))`,
          ),
        )
        .get(),
    ),
    one(
      db
        .select({ c: count() })
        .from(nodes)
        .where(inDomain(nodes.id, domain))
        .get(),
    ),
    one(
      db
        .select({ c: count() })
        .from(edges)
        .where(eq(edges.typeDomain, domain))
        .get(),
    ),
  ]);
  return { stories, pending, nodes: nodeCount, edges: edgeCount };
}

// Stories per week, each week named by its Monday. SQLite's `weekday 0` moves
// a date forward to its Sunday, so six days back is that week's Monday.
async function storiesByWeek(db: AppDatabase, domain: string) {
  const week = sql<string>`date(${documents.published}, 'weekday 0', '-6 days')`;
  const rows = await db
    .select({ week, count: count() })
    .from(documents)
    .where(
      and(
        sql`(${documents.domain} = ${domain} or exists (select 1 from document_domains dd where dd.document_id = ${documents.id} and dd.domain = ${domain}))`,
        sql`${documents.published} is not null`,
      ),
    )
    .groupBy(week)
    .orderBy(desc(week))
    .limit(WEEKS);
  return rows.reverse();
}

async function factsByType(db: AppDatabase, domain: string, types: string[]) {
  if (types.length === 0) return [];
  return db
    .select({ type: nodes.type, count: count() })
    .from(nodes)
    .where(and(inDomain(nodes.id, domain), inArray(nodes.type, types)))
    .groupBy(nodes.type)
    .orderBy(desc(count()));
}

// The actors with the most relations in the domain. Facts are left out: a
// fact is what actors take part in, not an actor.
async function actors(db: AppDatabase, domain: string, facts: string[]) {
  const degree = count(edges.id);
  return db
    .select({ id: nodes.id, name: nodes.name, type: nodes.type, degree })
    .from(nodes)
    .innerJoin(
      edges,
      or(eq(edges.sourceId, nodes.id), eq(edges.targetId, nodes.id)),
    )
    .where(
      and(
        eq(edges.typeDomain, domain),
        facts.length ? notInArray(nodes.type, facts) : undefined,
      ),
    )
    .groupBy(nodes.id)
    .orderBy(desc(degree), asc(nodes.name))
    .limit(ACTORS);
}

async function recentStories(db: AppDatabase, domain: string) {
  return db
    .select({
      id: documents.id,
      ref: documents.ref,
      outlet: documents.outlet,
      published: documents.published,
      title: documents.title,
    })
    .from(documents)
    .where(
      and(
        sql`(${documents.domain} = ${domain} or exists (select 1 from document_domains dd where dd.document_id = ${documents.id} and dd.domain = ${domain}))`,
        eq(documents.restricted, false),
      ),
    )
    .orderBy(desc(documents.published), desc(documents.id))
    .limit(RECENT);
}

export async function viewSummary(
  db: AppDatabase,
  domain: string,
  code: string,
) {
  const view = await db
    .select()
    .from(views)
    .where(and(eq(views.domain, domain), eq(views.code, code)))
    .get();
  if (!view) return null;

  const facts = await eventTypes(db, domain);
  const [fig, weeks, byType, top, recent] = await Promise.all([
    figures(db, domain),
    storiesByWeek(db, domain),
    factsByType(db, domain, facts),
    actors(db, domain, facts),
    recentStories(db, domain),
  ]);
  return {
    view,
    figures: fig,
    storiesByWeek: weeks,
    factsByType: byType,
    actors: top,
    recent,
  };
}

export function viewRoutes(db: AppDatabase): Hono<AppEnv> {
  const api = new Hono<AppEnv>();

  api.get("/", async (c) =>
    c.json({
      views: await db
        .select()
        .from(views)
        .orderBy(asc(views.domain), asc(views.position)),
    }),
  );

  api.get("/:domain/:code", async (c) => {
    const summary = await viewSummary(
      db,
      c.req.param("domain"),
      c.req.param("code"),
    );
    if (!summary) return c.json({ error: "not_found" }, 404);
    return c.json(summary);
  });

  return api;
}
