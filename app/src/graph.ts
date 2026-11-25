import { and, eq, sql, type SQL } from "drizzle-orm";

import type { AppDatabase } from "./db/index.ts";
import {
  confidenceLevels,
  documents,
  edgeEvidence,
  edges,
  layout,
  nodes,
  nodeTypes,
} from "./db/schema.ts";

export type GraphFilters = {
  domain?: string;
  type?: string;
  departamento?: string;
  confidence?: string;
  from?: string;
  to?: string;
  hops: number;
};

async function seedQuery(
  db: AppDatabase,
  f: GraphFilters,
): Promise<{ query: SQL; error?: undefined } | { error: string }> {
  const conds = [];
  if (f.domain) conds.push(eq(nodes.domain, f.domain));
  if (f.type) conds.push(eq(nodes.type, f.type));
  if (f.departamento) conds.push(eq(nodes.departamento, f.departamento));
  if (f.from || f.to) {
    const bounds = [
      f.from ? sql`and na.value >= ${f.from}` : sql``,
      f.to ? sql`and na.value <= ${f.to}` : sql``,
    ];
    conds.push(
      sql`exists (select 1 from node_attributes na
        where na.node_id = ${nodes.id} and na.key = 'date' ${sql.join(bounds, sql` `)})`,
    );
  }
  if (f.confidence) {
    const level = await db
      .select({ rank: confidenceLevels.rank })
      .from(confidenceLevels)
      .where(
        and(
          eq(confidenceLevels.code, f.confidence),
          f.domain ? eq(confidenceLevels.domain, f.domain) : undefined,
        ),
      )
      .limit(1)
      .get();
    if (!level) return { error: "unknown_confidence" };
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
  const query = db
    .select({ id: nodes.id })
    .from(nodes)
    .where(conds.length ? and(...conds) : undefined)
    .getSQL();
  return { query };
}

// D1 binds at most 100 parameters per query, so the node set stays in SQL:
// each hop is a CTE over the one before, and no query binds a node id.
function reachable(seed: SQL, hops: number): SQL {
  const parts = [sql`s0(id) as (${seed})`];
  for (let h = 1; h <= hops; h++) {
    const prev = sql.raw(`s${h - 1}`);
    parts.push(sql`${sql.raw(`s${h}`)}(id) as (
      select id from ${prev}
      union select source_id from edges where target_id in (select id from ${prev})
      union select target_id from edges where source_id in (select id from ${prev}))`);
  }
  return sql`with ${sql.join(parts, sql`, `)} select id from ${sql.raw(`s${hops}`)}`;
}

export async function filteredGraph(db: AppDatabase, f: GraphFilters) {
  const seed = await seedQuery(db, f);
  if (seed.error !== undefined) return { error: seed.error } as const;

  const seen = reachable(seed.query, Math.min(2, Math.max(0, f.hops)));
  const inView = and(
    sql`${edges.sourceId} in (${seen})`,
    sql`${edges.targetId} in (${seen})`,
  );

  const [nodeRows, edgeRows, typeRows, evRows] = await Promise.all([
    db
      .select({
        id: nodes.id,
        name: nodes.name,
        domain: nodes.domain,
        type: nodes.type,
        departamento: nodes.departamento,
        x: layout.x,
        y: layout.y,
        community: layout.community,
        degree: layout.degree,
      })
      .from(nodes)
      .leftJoin(layout, eq(layout.nodeId, nodes.id))
      .where(sql`${nodes.id} in (${seen})`),
    db.select().from(edges).where(inView),
    db.select().from(nodeTypes),
    db
      .select({
        edgeId: edgeEvidence.edgeId,
        code: confidenceLevels.code,
        rank: confidenceLevels.rank,
        lineStyle: confidenceLevels.lineStyle,
        reviewed: edgeEvidence.reviewed,
      })
      .from(edgeEvidence)
      .innerJoin(
        confidenceLevels,
        and(
          eq(confidenceLevels.domain, edgeEvidence.confidenceDomain),
          eq(confidenceLevels.code, edgeEvidence.confidence),
        ),
      )
      .where(
        sql`${edgeEvidence.edgeId} in (select ${edges.id} from ${edges} where ${inView})`,
      ),
  ]);

  const confidenceByEdge = new Map<
    number,
    { code: string; rank: number; lineStyle: string }
  >();
  const reviewedEdges = new Set<number>();
  for (const ev of evRows) {
    const cur = confidenceByEdge.get(ev.edgeId);
    if (!cur || ev.rank < cur.rank) {
      confidenceByEdge.set(ev.edgeId, {
        code: ev.code,
        rank: ev.rank,
        lineStyle: ev.lineStyle,
      });
    }
    if (ev.reviewed) reviewedEdges.add(ev.edgeId);
  }
  const colourByType = new Map(
    typeRows.map((t) => [`${t.domain}/${t.code}`, t.colour]),
  );

  const degreeInView = new Map<number, number>();
  for (const e of edgeRows) {
    degreeInView.set(e.sourceId, (degreeInView.get(e.sourceId) ?? 0) + 1);
    degreeInView.set(e.targetId, (degreeInView.get(e.targetId) ?? 0) + 1);
  }

  return {
    nodes: nodeRows.map((n) => ({
      ...n,
      colour: colourByType.get(`${n.domain}/${n.type}`) ?? "#888888",
      degree: n.degree ?? degreeInView.get(n.id) ?? 0,
    })),
    edges: edgeRows.map((e) => ({
      id: e.id,
      source: e.sourceId,
      target: e.targetId,
      type: e.type,
      confidence: confidenceByEdge.get(e.id) ?? null,
      reviewed: reviewedEdges.has(e.id),
    })),
  } as const;
}

export async function graphStats(db: AppDatabase) {
  const nodeCount = await db
    .select({ c: sql<number>`count(*)` })
    .from(nodes)
    .get();
  const edgeCount = await db
    .select({ c: sql<number>`count(*)` })
    .from(edges)
    .get();
  const docCount = await db
    .select({ c: sql<number>`count(*)` })
    .from(documents)
    .get();
  const evRows = await db
    .select({
      edgeId: edgeEvidence.edgeId,
      code: confidenceLevels.code,
      rank: confidenceLevels.rank,
    })
    .from(edgeEvidence)
    .innerJoin(
      confidenceLevels,
      and(
        eq(confidenceLevels.domain, edgeEvidence.confidenceDomain),
        eq(confidenceLevels.code, edgeEvidence.confidence),
      ),
    );
  const topByEdge = new Map<number, { code: string; rank: number }>();
  for (const ev of evRows) {
    const cur = topByEdge.get(ev.edgeId);
    if (!cur || ev.rank < cur.rank) topByEdge.set(ev.edgeId, ev);
  }
  const byCode = new Map<string, number>();
  for (const t of topByEdge.values()) {
    byCode.set(t.code, (byCode.get(t.code) ?? 0) + 1);
  }
  return {
    nodes: nodeCount?.c ?? 0,
    edges: edgeCount?.c ?? 0,
    documents: docCount?.c ?? 0,
    edgesByTopConfidence: Object.fromEntries(byCode),
  };
}
