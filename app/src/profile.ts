import { and, asc, count, desc, eq, inArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import type { AppDatabase } from "./db/index.ts";
import {
  aliases,
  confidenceLevels,
  documents,
  edgeEvidence,
  edges,
  nodeAttributes,
  nodes,
} from "./db/schema.ts";
import { domainList, splitDomains } from "./node-domains.ts";

// The types that act: senior staff ask who is behind a fact, so places,
// subjects and facts are not ranked as actors.
export const ACTOR_TYPES = ["organization", "person", "company"];

// D1 binds at most 100 parameters. A hub has hundreds of relations, so every
// query below selects the node's edges with a subquery on its id, never with
// a list of ids read back into JavaScript.

const other = alias(nodes, "other");

function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function touches(id: number) {
  return or(eq(edges.sourceId, id), eq(edges.targetId, id));
}

export type Evidence = {
  edgeId: number;
  documentId: number | null;
  ref: string | null;
  outlet: string | null;
  published: string | null;
  title: string | null;
  restricted: boolean | null;
  confidence: string;
  rank: number;
  reviewed: boolean;
  excerpt: string;
};

export type Relation = {
  id: number;
  typeDomain: string;
  type: string;
  direction: "out" | "in";
  other: {
    id: number;
    name: string;
    type: string;
    departamento: string | null;
  };
  validFrom: string | null;
  validTo: string | null;
  /** The strongest confidence among the evidence, or null with none. */
  confidence: string | null;
  /** True once a reviewer vouches for at least one piece of evidence. */
  reviewed: boolean;
  evidence: Evidence[];
};

/** A node with its aliases, attributes and one-hop relations, or null. */
export async function nodeProfile(db: AppDatabase, id: number) {
  const row = await db
    .select({
      id: nodes.id,
      name: nodes.name,
      type: nodes.type,
      departamento: nodes.departamento,
      ubigeo: nodes.ubigeo,
      notes: nodes.notes,
      domains: domainList(nodes.id),
    })
    .from(nodes)
    .where(eq(nodes.id, id))
    .get();
  if (!row) return null;

  const [aliasRows, attributes, edgeRows, evidence] = await Promise.all([
    db
      .select({ alias: aliases.alias })
      .from(aliases)
      .where(eq(aliases.nodeId, id))
      .orderBy(aliases.alias),
    db
      .select({ key: nodeAttributes.key, value: nodeAttributes.value })
      .from(nodeAttributes)
      .where(eq(nodeAttributes.nodeId, id)),
    db
      .select({
        id: edges.id,
        typeDomain: edges.typeDomain,
        type: edges.type,
        sourceId: edges.sourceId,
        validFrom: edges.validFrom,
        validTo: edges.validTo,
        otherId: other.id,
        otherName: other.name,
        otherType: other.type,
        otherDepartamento: other.departamento,
      })
      .from(edges)
      .innerJoin(
        other,
        eq(
          other.id,
          sql`case when ${edges.sourceId} = ${id}
            then ${edges.targetId} else ${edges.sourceId} end`,
        ),
      )
      .where(touches(id))
      .orderBy(asc(edges.type), asc(other.name)),
    db
      .select({
        edgeId: edgeEvidence.edgeId,
        documentId: documents.id,
        ref: documents.ref,
        outlet: documents.outlet,
        published: documents.published,
        title: documents.title,
        restricted: documents.restricted,
        confidence: edgeEvidence.confidence,
        rank: confidenceLevels.rank,
        reviewed: edgeEvidence.reviewed,
        excerpt: edgeEvidence.excerpt,
      })
      .from(edgeEvidence)
      .innerJoin(
        confidenceLevels,
        and(
          eq(confidenceLevels.domain, edgeEvidence.confidenceDomain),
          eq(confidenceLevels.code, edgeEvidence.confidence),
        ),
      )
      .leftJoin(documents, eq(documents.id, edgeEvidence.documentId))
      .where(
        inArray(
          edgeEvidence.edgeId,
          db.select({ id: edges.id }).from(edges).where(touches(id)),
        ),
      )
      .orderBy(asc(confidenceLevels.rank), desc(documents.published)),
  ]);

  const byEdge = new Map<number, Evidence[]>();
  for (const e of evidence) {
    byEdge.set(e.edgeId, [...(byEdge.get(e.edgeId) ?? []), e]);
  }
  const relations: Relation[] = edgeRows.map((e) => {
    const rows = byEdge.get(e.id) ?? [];
    return {
      id: e.id,
      typeDomain: e.typeDomain,
      type: e.type,
      direction: e.sourceId === id ? "out" : "in",
      other: {
        id: e.otherId,
        name: e.otherName,
        type: e.otherType,
        departamento: e.otherDepartamento,
      },
      validFrom: e.validFrom,
      validTo: e.validTo,
      confidence: rows[0]?.confidence ?? null,
      reviewed: rows.some((x) => x.reviewed),
      evidence: rows,
    };
  });

  return {
    node: {
      ...row,
      domains: splitDomains(row.domains),
      // A machine-made node holds its own name as an alias, so no other node
      // takes it; the profile lists only the other names.
      aliases: aliasRows
        .map((a) => a.alias)
        .filter((a) => !sameName(a, row.name)),
      attributes,
    },
    relations,
  };
}

/** The actors with the most relations, in one domain or in all of them. */
export async function topActors(
  db: AppDatabase,
  { domain, limit }: { domain?: string; limit: number },
) {
  const degree = count(edges.id);
  return db
    .select({
      id: nodes.id,
      name: nodes.name,
      type: nodes.type,
      departamento: nodes.departamento,
      degree,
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
}
