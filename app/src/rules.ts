import { and, eq, inArray, sql } from "drizzle-orm";

import type { Config } from "./config.ts";
import type { AppDatabase } from "./db/index.ts";
import {
  aliases,
  documentExclusions,
  documents,
  edgeEvidence,
  edges,
  edgeTypes,
  nodes,
  nodeTypes,
  confidenceLevels,
} from "./db/schema.ts";

function isHttpUrl(ref: string): boolean {
  try {
    const url = new URL(ref);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.hostname.length > 0
    );
  } catch {
    return false;
  }
}

export class RuleError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

type DB = AppDatabase;

export async function getOrCreateDocument(
  db: DB,
  input: {
    ref: string;
    outlet?: string;
    published?: string;
    title: string;
    summary?: string;
    domain: string;
    restricted?: boolean;
    text?: string;
  },
): Promise<number> {
  const isUrl = isHttpUrl(input.ref);
  const isClosed = /^closed:[0-9a-f]{64}$/.test(input.ref);
  if (!isUrl && !isClosed) {
    throw new RuleError(
      "invalid_ref",
      `document ref must be an http(s) URL or closed:<sha256>, got "${input.ref}"`,
    );
  }
  const excluded = await db
    .select({ ref: documentExclusions.ref })
    .from(documentExclusions)
    .where(eq(documentExclusions.ref, input.ref))
    .get();
  if (excluded) {
    throw new RuleError(
      "document_excluded",
      `document ref was deleted before and stays out: "${input.ref}"`,
    );
  }
  const existing = await db
    .select({ id: documents.id })
    .from(documents)
    .where(eq(documents.ref, input.ref))
    .get();
  if (existing) return existing.id;
  await db
    .insert(documents)
    .values(input)
    .onConflictDoNothing({ target: documents.ref });
  const row = await db
    .select({ id: documents.id })
    .from(documents)
    .where(eq(documents.ref, input.ref))
    .get();
  if (!row) throw new Error("document insert failed");
  return row.id;
}

async function typeRow(db: DB, domain: string, code: string) {
  return db
    .select()
    .from(nodeTypes)
    .where(and(eq(nodeTypes.domain, domain), eq(nodeTypes.code, code)))
    .get();
}

export async function typeAncestors(
  db: DB,
  domain: string,
  code: string,
): Promise<Set<string>> {
  const seen = new Set<string>([code]);
  let current = code;
  for (;;) {
    const row = await typeRow(db, domain, current);
    if (!row?.parent || seen.has(row.parent)) return seen;
    seen.add(row.parent);
    current = row.parent;
  }
}

export async function insertNode(
  db: DB,
  config: Config,
  input: {
    name: string;
    domain: string;
    type: string;
    departamento?: string;
    ubigeo?: string;
    notes?: string;
    aliases?: string[];
    attributes?: { key: string; value: string; documentId?: number }[];
  },
): Promise<number> {
  const type = await typeRow(db, input.domain, input.type);
  if (!type) {
    throw new RuleError(
      "unknown_node_type",
      `node type ${input.domain}/${input.type} does not exist`,
    );
  }
  if (type.isPerson && !config.allowPersons) {
    throw new RuleError(
      "persons_disabled",
      `node type ${input.type} is a person and ALLOW_PERSONS is false`,
    );
  }

  for (const alias of input.aliases ?? []) {
    const owner = await aliasOwner(db, alias);
    if (owner !== null) {
      throw new RuleError(
        "alias_in_use",
        `alias "${alias}" already belongs to node ${owner}`,
      );
    }
  }

  const node = await db
    .insert(nodes)
    .values({
      name: input.name,
      domain: input.domain,
      type: input.type,
      departamento: input.departamento ?? null,
      ubigeo: input.ubigeo ?? null,
      notes: input.notes ?? null,
    })
    .returning({ id: nodes.id })
    .get();
  if (!node) throw new Error("node insert failed");

  for (const alias of input.aliases ?? []) {
    await addAlias(db, node.id, alias);
  }
  return node.id;
}

export async function addAlias(
  db: DB,
  nodeId: number,
  alias: string,
): Promise<void> {
  const owner = await aliasOwner(db, alias);
  if (owner !== null && owner !== nodeId) {
    throw new RuleError(
      "alias_in_use",
      `alias "${alias}" already belongs to node ${owner}`,
    );
  }
  if (owner === nodeId) return;
  await db.insert(aliases).values({ nodeId, alias });
}

export async function aliasOwner(
  db: DB,
  alias: string,
): Promise<number | null> {
  const row = await db
    .select({ nodeId: aliases.nodeId })
    .from(aliases)
    .where(sql`lower(${aliases.alias}) = lower(${alias})`)
    .get();
  return row?.nodeId ?? null;
}

export type EvidenceInput = {
  documentId: number;
  confidence: string;
  excerpt?: string;
  reviewed?: boolean;
};

export async function insertEdge(
  db: DB,
  input: {
    sourceId: number;
    targetId: number;
    domain: string;
    type: string;
    validFrom?: string;
    validTo?: string;
    evidence: EvidenceInput[];
  },
): Promise<number> {
  if (input.evidence.length === 0) {
    throw new RuleError(
      "evidence_required",
      "an edge needs at least one evidence row",
    );
  }

  const edgeType = await db
    .select()
    .from(edgeTypes)
    .where(
      and(eq(edgeTypes.domain, input.domain), eq(edgeTypes.code, input.type)),
    )
    .get();
  if (!edgeType) {
    throw new RuleError(
      "unknown_edge_type",
      `edge type ${input.domain}/${input.type} does not exist`,
    );
  }

  const [source, target] = await Promise.all([
    db.select().from(nodes).where(eq(nodes.id, input.sourceId)).get(),
    db.select().from(nodes).where(eq(nodes.id, input.targetId)).get(),
  ]);
  if (!source || !target) {
    throw new RuleError(
      "unknown_endpoint",
      "edge endpoint node does not exist",
    );
  }
  if (source.domain !== input.domain || target.domain !== input.domain) {
    throw new RuleError(
      "cross_domain",
      `${input.type} endpoints must belong to domain ${input.domain}`,
    );
  }

  const sourceOk = await typeAllowed(
    db,
    input.domain,
    source.type,
    edgeType.sourceTypes,
  );
  const targetOk = await typeAllowed(
    db,
    input.domain,
    target.type,
    edgeType.targetTypes,
  );
  if (!sourceOk || !targetOk) {
    throw new RuleError(
      "type_not_allowed",
      `${input.type} does not allow ${source.type} -> ${target.type}`,
    );
  }

  const dup = await db
    .select({ id: edges.id })
    .from(edges)
    .where(
      and(
        eq(edges.sourceId, input.sourceId),
        eq(edges.targetId, input.targetId),
        eq(edges.typeDomain, input.domain),
        eq(edges.type, input.type),
      ),
    )
    .get();
  if (dup) {
    throw new RuleError(
      "duplicate_edge",
      `edge ${input.type} already exists between ${input.sourceId} and ${input.targetId}`,
    );
  }

  const validConfidences = await db
    .select({ code: confidenceLevels.code })
    .from(confidenceLevels)
    .where(
      and(
        eq(confidenceLevels.domain, input.domain),
        inArray(
          confidenceLevels.code,
          input.evidence.map((e) => e.confidence),
        ),
      ),
    );
  if (
    validConfidences.length !==
    new Set(input.evidence.map((e) => e.confidence)).size
  ) {
    throw new RuleError(
      "unknown_confidence",
      `evidence uses a confidence level that ${input.domain} does not define`,
    );
  }

  const edge = await db
    .insert(edges)
    .values({
      sourceId: input.sourceId,
      targetId: input.targetId,
      typeDomain: input.domain,
      type: input.type,
      validFrom: input.validFrom ?? null,
      validTo: input.validTo ?? null,
    })
    .returning({ id: edges.id })
    .get();
  if (!edge) throw new Error("edge insert failed");

  for (const e of input.evidence) {
    await db.insert(edgeEvidence).values({
      edgeId: edge.id,
      documentId: e.documentId,
      confidenceDomain: input.domain,
      confidence: e.confidence,
      excerpt: e.excerpt ?? "",
      reviewed: e.reviewed ?? true,
    });
  }
  return edge.id;
}

async function typeAllowed(
  db: DB,
  domain: string,
  actualType: string,
  allowedTypes: string[],
): Promise<boolean> {
  const ancestors = await typeAncestors(db, domain, actualType);
  return allowedTypes.some((t) => ancestors.has(t));
}

export async function edgeConfidence(
  db: DB,
  edgeId: number,
): Promise<{ code: string; rank: number } | null> {
  const row = await db
    .select({
      code: edgeEvidence.confidence,
      rank: confidenceLevels.rank,
    })
    .from(edgeEvidence)
    .innerJoin(
      confidenceLevels,
      and(
        eq(confidenceLevels.domain, edgeEvidence.confidenceDomain),
        eq(confidenceLevels.code, edgeEvidence.confidence),
      ),
    )
    .where(eq(edgeEvidence.edgeId, edgeId))
    .orderBy(confidenceLevels.rank)
    .limit(1)
    .get();
  return row ?? null;
}
