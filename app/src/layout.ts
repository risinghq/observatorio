import type { BatchItem } from "drizzle-orm/batch";
import Graph from "graphology";
import louvain from "graphology-communities-louvain";
import forceAtlas2 from "graphology-layout-forceatlas2";
import betweennessCentrality from "graphology-metrics/centrality/betweenness";

import type { AppDatabase } from "./db/index.ts";
import { edges, layout, nodes } from "./db/schema.ts";

export type LayoutResult = {
  nodes: number;
  edges: number;
  communities: number;
};

function mulberry32(initial: number): () => number {
  let a = initial >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedPosition(id: number): { x: number; y: number } {
  const a = (id * 2654435761) % 4294967296;
  const b = (a ^ (a >>> 15)) * 2246822519;
  const t = ((b ^ (b >>> 13)) % 100000) / 100000;
  const angle = t * Math.PI * 2;
  return { x: Math.cos(angle) * 100, y: Math.sin(angle) * 100 };
}

export async function recomputeLayout(db: AppDatabase): Promise<LayoutResult> {
  const nodeRows = await db
    .select({ id: nodes.id })
    .from(nodes)
    .orderBy(nodes.id);
  const edgeRows = await db
    .select({ sourceId: edges.sourceId, targetId: edges.targetId })
    .from(edges);

  const graph = new Graph({ type: "undirected", multi: false });
  for (const n of nodeRows) {
    graph.addNode(String(n.id), seedPosition(n.id));
  }
  let edgeCount = 0;
  for (const e of edgeRows) {
    const s = String(e.sourceId);
    const t = String(e.targetId);
    if (
      s !== t &&
      graph.hasNode(s) &&
      graph.hasNode(t) &&
      !graph.hasEdge(s, t)
    ) {
      graph.addEdge(s, t);
      edgeCount++;
    }
  }

  const positions =
    graph.order > 0
      ? forceAtlas2(graph, {
          iterations: 300,
          settings: { barnesHutOptimize: graph.order > 200, gravity: 1 },
        })
      : {};
  const communities =
    graph.order > 0 ? louvain(graph, { rng: mulberry32(1) }) : {};
  const betweenness = graph.order > 0 ? betweennessCentrality(graph) : {};

  const upserts: BatchItem<"sqlite">[] = nodeRows.map((n) => {
    const key = String(n.id);
    const pos = positions[key] ?? graph.getNodeAttributes(key);
    return db
      .insert(layout)
      .values({
        nodeId: n.id,
        x: pos.x,
        y: pos.y,
        community: communities[key] ?? 0,
        degree: graph.hasNode(key) ? graph.degree(key) : 0,
        betweenness: betweenness[key] ?? 0,
      })
      .onConflictDoUpdate({
        target: layout.nodeId,
        set: {
          x: pos.x,
          y: pos.y,
          community: communities[key] ?? 0,
          degree: graph.hasNode(key) ? graph.degree(key) : 0,
          betweenness: betweenness[key] ?? 0,
        },
      });
  });
  if (upserts.length > 0) {
    await db.batch(upserts as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  }

  return {
    nodes: nodeRows.length,
    edges: edgeCount,
    communities: new Set(Object.values(communities)).size,
  };
}
