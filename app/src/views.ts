import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  sql,
  type SQL,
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
import { topActors } from "./network.ts";
import { inDomain, qualified } from "./node-domains.ts";

const ACTORS = 8;
const RECENT = 6;
const WEEKS = 12;

// The predicates below sit in select lists too, where Drizzle writes a bare
// "id" that would bind to the subquery's own table, so the story's id is
// always qualified.
const STORY = qualified(documents.id);
const STORY_DOMAIN = qualified(documents.domain);

/** True when the story belongs to the domain, as its own or an added one. */
function storyInDomain(domain: string): SQL {
  return sql`(${STORY_DOMAIN} = ${domain} or exists (select 1 from document_domains dd
    where dd.document_id = ${STORY} and dd.domain = ${domain}))`;
}

/** True when the story still holds a proposed mention or claim of the domain. */
function pendingIn(domain: string): SQL {
  return sql`(exists (select 1 from mentions m where m.document_id = ${STORY}
      and coalesce(m.domain, ${STORY_DOMAIN}) = ${domain} and m.status = 'proposed')
    or exists (select 1 from claims c2 where c2.document_id = ${STORY}
      and c2.type_domain = ${domain} and c2.status = 'proposed'))`;
}

/** The first day of the current month in Peru, as YYYY-MM-DD. */
export function monthStart(now = new Date()): string {
  const month = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
  }).format(now);
  return `${month}-01`;
}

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

async function storiesSince(db: AppDatabase, domain: string, since: string) {
  const row = await db
    .select({ c: count() })
    .from(documents)
    .where(and(storyInDomain(domain), gte(documents.published, since)))
    .get();
  return row?.c ?? 0;
}

async function figures(db: AppDatabase, domain: string) {
  const one = async (q: Promise<{ c: number } | undefined>) =>
    (await q)?.c ?? 0;
  const domainEdges = eq(edges.typeDomain, domain);
  const [stories, thisMonth, pending, nodeCount, edgeCount, reviewedEdges] =
    await Promise.all([
      one(
        db
          .select({ c: count() })
          .from(documents)
          .where(storyInDomain(domain))
          .get(),
      ),
      storiesSince(db, domain, monthStart()),
      one(
        db
          .select({ c: count() })
          .from(documents)
          .where(and(storyInDomain(domain), pendingIn(domain)))
          .get(),
      ),
      one(
        db
          .select({ c: count() })
          .from(nodes)
          .where(inDomain(nodes.id, domain))
          .get(),
      ),
      one(db.select({ c: count() }).from(edges).where(domainEdges).get()),
      one(
        db
          .select({ c: count() })
          .from(edges)
          .where(
            and(
              domainEdges,
              sql`exists (select 1 from edge_evidence ee
                where ee.edge_id = ${edges.id} and ee.reviewed = 1)`,
            ),
          )
          .get(),
      ),
    ]);
  return {
    stories,
    storiesThisMonth: thisMonth,
    pending,
    nodes: nodeCount,
    edges: edgeCount,
    reviewedEdges,
  };
}

// Stories per week, each week named by its Monday. SQLite's `weekday 0` moves
// a date forward to its Sunday, so six days back is that week's Monday.
async function storiesByWeek(db: AppDatabase, domain: string) {
  const week = sql<string>`date(${documents.published}, 'weekday 0', '-6 days')`;
  const rows = await db
    .select({ week, count: count() })
    .from(documents)
    .where(and(storyInDomain(domain), sql`${documents.published} is not null`))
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

async function recentStories(db: AppDatabase, domain: string) {
  const rows = await db
    .select({
      id: documents.id,
      ref: documents.ref,
      outlet: documents.outlet,
      published: documents.published,
      title: documents.title,
      pending: sql<number>`case when ${pendingIn(domain)} then 1 else 0 end`,
    })
    .from(documents)
    .where(and(storyInDomain(domain), eq(documents.restricted, false)))
    .orderBy(desc(documents.published), desc(documents.id))
    .limit(RECENT);
  return rows.map(({ pending, ...r }) => ({ ...r, reviewed: !pending }));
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
    topActors(db, { domain, limit: ACTORS }),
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

/** Every view, each with its domain's stories this month. */
async function viewList(db: AppDatabase) {
  const rows = await db
    .select()
    .from(views)
    .orderBy(asc(views.domain), asc(views.position));
  const since = monthStart();
  const domains = [...new Set(rows.map((v) => v.domain))];
  const counts = new Map(
    await Promise.all(
      domains.map(async (d) => [d, await storiesSince(db, d, since)] as const),
    ),
  );
  return rows.map((v) => ({ ...v, month: counts.get(v.domain) ?? 0 }));
}

export function viewRoutes(db: AppDatabase): Hono<AppEnv> {
  const api = new Hono<AppEnv>();

  api.get("/", async (c) => c.json({ views: await viewList(db) }));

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
