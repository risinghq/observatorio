import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  like,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { Hono } from "hono";

import type { AppEnv } from "./auth.ts";
import type { AppDatabase } from "./db/index.ts";
import { documents, edges, nodes } from "./db/schema.ts";
import {
  domainList,
  inDomain,
  qualified,
  splitDomains,
} from "./node-domains.ts";

// The types that act: senior staff ask who is behind a fact, so places,
// subjects and facts are not ranked as actors.
export const ACTOR_TYPES = ["organization", "person", "company"];

const SEARCH_LIMIT = 50;
const TOP_LIMIT = 50;

/** True when a reviewer vouches for at least one piece of the edge's evidence. */
function edgeReviewed(edgeId: SQLiteColumn | SQL): SQL {
  return sql`exists (select 1 from edge_evidence ee
    where ee.edge_id = ${edgeId} and ee.reviewed = 1)`;
}

export type NetworkNode = {
  id: number;
  name: string;
  type: string;
  departamento: string | null;
  degree: number;
  reviewed: number;
  domains: string[];
  /** The alias the search matched, when the name did not match. */
  alias: string | null;
};

function withDomains<T extends { domains: string | null }>(rows: T[]) {
  return rows.map((r) => ({ ...r, domains: splitDomains(r.domains) }));
}

/** The actors with the most relations, in one domain or in all of them. */
export async function topActors(
  db: AppDatabase,
  { domain, limit }: { domain?: string; limit: number },
): Promise<NetworkNode[]> {
  const degree = count(edges.id);
  const rows = await db
    .select({
      id: nodes.id,
      name: nodes.name,
      type: nodes.type,
      departamento: nodes.departamento,
      degree,
      reviewed: sql<number>`sum(case when ${edgeReviewed(edges.id)} then 1 else 0 end)`,
      domains: domainList(nodes.id),
      alias: sql<string | null>`null`,
    })
    .from(nodes)
    .innerJoin(
      edges,
      or(eq(edges.sourceId, nodes.id), eq(edges.targetId, nodes.id)),
    )
    .where(
      and(
        inArray(nodes.type, ACTOR_TYPES),
        domain ? eq(edges.typeDomain, domain) : undefined,
      ),
    )
    .groupBy(nodes.id)
    .orderBy(desc(degree), asc(nodes.name))
    .limit(limit);
  return withDomains(rows);
}

/** Nodes of any type whose name or an alias contains the query. */
export async function searchNodes(
  db: AppDatabase,
  { q, domain }: { q: string; domain?: string },
): Promise<NetworkNode[]> {
  const node = qualified(nodes.id);
  const pattern = `%${q}%`;
  const scope = domain ? sql`and e.type_domain = ${domain}` : sql``;
  const degree = sql<number>`(select count(*) from edges e
    where (e.source_id = ${node} or e.target_id = ${node}) ${scope})`;
  const reviewed = sql<number>`(select count(*) from edges e
    where (e.source_id = ${node} or e.target_id = ${node}) ${scope}
      and ${edgeReviewed(sql`e.id`)})`;
  const rows = await db
    .select({
      id: nodes.id,
      name: nodes.name,
      type: nodes.type,
      departamento: nodes.departamento,
      degree,
      reviewed,
      domains: domainList(nodes.id),
      alias: sql<
        string | null
      >`case when ${qualified(nodes.name)} like ${pattern}
        then null else (select a.alias from aliases a
          where a.node_id = ${node} and a.alias like ${pattern}
          order by a.alias limit 1) end`,
    })
    .from(nodes)
    .where(
      and(
        or(
          like(nodes.name, pattern),
          sql`exists (select 1 from aliases a
            where a.node_id = ${nodes.id} and a.alias like ${pattern})`,
        ),
        domain ? inDomain(nodes.id, domain) : undefined,
      ),
    )
    .orderBy(desc(degree), asc(nodes.name))
    .limit(SEARCH_LIMIT);
  return withDomains(rows);
}

/** The size of the whole network and the date of its newest story. */
export async function networkTotals(db: AppDatabase) {
  const [n, e, r, d] = await Promise.all([
    db.select({ c: count() }).from(nodes).get(),
    db.select({ c: count() }).from(edges).get(),
    db.select({ c: count() }).from(edges).where(edgeReviewed(edges.id)).get(),
    db
      .select({ at: sql<string | null>`max(${documents.published})` })
      .from(documents)
      .get(),
  ]);
  return {
    nodes: n?.c ?? 0,
    edges: e?.c ?? 0,
    reviewed: r?.c ?? 0,
    dataAsOf: d?.at ?? null,
  };
}

export function networkRoutes(db: AppDatabase): Hono<AppEnv> {
  const api = new Hono<AppEnv>();

  api.get("/", async (c) => c.json(await networkTotals(db)));

  // Without a query the list is the most connected actors.
  api.get("/nodes", async (c) => {
    const q = c.req.query("q")?.trim();
    const domain = c.req.query("domain") || undefined;
    const rows = q
      ? await searchNodes(db, { q, domain })
      : await topActors(db, { domain, limit: TOP_LIMIT });
    return c.json({ nodes: rows });
  });

  return api;
}
