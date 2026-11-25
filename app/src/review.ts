import { and, desc, eq, inArray, isNull, like, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { alias, union } from "drizzle-orm/sqlite-core";
import { parse } from "csv-parse/sync";

import type { Config } from "./config.ts";
import type { AppDatabase } from "./db/index.ts";
import {
  aliases,
  claims,
  confidenceLevels,
  documentExclusions,
  documents,
  edgeEvidence,
  edges,
  edgeTypes,
  mentions,
  nodeAttributes,
  nodes,
  reviewLog,
  type ReviewStatus,
} from "./db/schema.ts";
import {
  aliasOwner,
  getOrCreateDocument,
  insertEdge,
  insertNode,
  RuleError,
} from "./rules.ts";

type DB = AppDatabase;

async function log(
  db: DB,
  actor: string,
  action: string,
  objectType: string,
  objectId: string | number,
  detail?: unknown,
): Promise<void> {
  await db.insert(reviewLog).values({
    actor,
    action,
    objectType,
    objectId: String(objectId),
    detail: detail === undefined ? null : JSON.stringify(detail),
  });
}

export type BatchResult = { done: number[]; failed: Failure[] };
export type Failure = { id: number; error: string; message: string };

async function batch(
  ids: number[],
  each: (id: number) => Promise<void>,
): Promise<BatchResult> {
  const done: number[] = [];
  const failed: Failure[] = [];
  for (const id of ids) {
    try {
      await each(id);
      done.push(id);
    } catch (err) {
      failed.push({
        id,
        error: err instanceof RuleError ? err.code : "internal",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return { done, failed };
}

export async function listMentions(
  db: DB,
  status: ReviewStatus = "proposed",
  page = 0,
) {
  const linkedNode = alias(nodes, "linked_node");
  return db
    .select({
      id: mentions.id,
      proposedName: mentions.proposedName,
      proposedType: mentions.proposedType,
      excerpt: mentions.excerpt,
      status: mentions.status,
      nodeId: mentions.nodeId,
      nodeName: linkedNode.name,
      createdAt: mentions.createdAt,
      documentId: documents.id,
      documentTitle: documents.title,
      documentOutlet: documents.outlet,
      documentPublished: documents.published,
      domain: sql<string>`coalesce(${mentions.domain}, ${documents.domain})`,
    })
    .from(mentions)
    .innerJoin(documents, eq(documents.id, mentions.documentId))
    .leftJoin(linkedNode, eq(linkedNode.id, mentions.nodeId))
    .where(eq(mentions.status, status))
    .orderBy(desc(mentions.id))
    .limit(100)
    .offset(page * 100);
}

function normalize(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

function bigrams(s: string): Set<string> {
  const out = new Set<string>();
  const t = ` ${s} `;
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
}

function similarity(a: string, b: string): number {
  const A = bigrams(normalize(a));
  const B = bigrams(normalize(b));
  if (A.size === 0 || B.size === 0) return 0;
  let common = 0;
  for (const g of A) if (B.has(g)) common++;
  return (2 * common) / (A.size + B.size);
}

export async function mentionCandidates(db: DB, mentionId: number) {
  const row = await db
    .select({
      proposedName: mentions.proposedName,
      domain: sql<string>`coalesce(${mentions.domain}, ${documents.domain})`,
    })
    .from(mentions)
    .innerJoin(documents, eq(documents.id, mentions.documentId))
    .where(eq(mentions.id, mentionId))
    .get();
  if (!row) throw new RuleError("not_found", `mention ${mentionId} not found`);

  const domainNodes = await db
    .select({
      id: nodes.id,
      name: nodes.name,
      type: nodes.type,
      domain: nodes.domain,
      departamento: nodes.departamento,
    })
    .from(nodes)
    .where(eq(nodes.domain, row.domain));
  const aliasRows = await db
    .select({ nodeId: aliases.nodeId, alias: aliases.alias })
    .from(aliases)
    .innerJoin(nodes, eq(nodes.id, aliases.nodeId))
    .where(eq(nodes.domain, row.domain));

  const target = normalize(row.proposedName);
  const scored = domainNodes.map((n) => {
    const nodeAliases = aliasRows
      .filter((a) => a.nodeId === n.id)
      .map((a) => a.alias);
    const aliasHit = nodeAliases.some((a) => normalize(a) === target);
    const score = aliasHit
      ? 1
      : Math.max(
          similarity(row.proposedName, n.name),
          ...nodeAliases.map((a) => similarity(row.proposedName, a) * 0.9),
          0,
        );
    return { node: n, aliases: nodeAliases, score, aliasHit };
  });
  return scored
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
}

async function requireMention(db: DB, id: number) {
  const m = await db
    .select()
    .from(mentions)
    .innerJoin(documents, eq(documents.id, mentions.documentId))
    .where(eq(mentions.id, id))
    .get();
  if (!m) throw new RuleError("not_found", `mention ${id} not found`);
  return m;
}

async function linkOne(
  db: DB,
  actor: string,
  mentionId: number,
  nodeId: number,
): Promise<void> {
  const { mentions: m, documents: doc } = await requireMention(db, mentionId);
  if (m.status !== "proposed") {
    throw new RuleError(
      "already_reviewed",
      `mention ${mentionId} is ${m.status}`,
    );
  }
  const node = await db
    .select({ id: nodes.id })
    .from(nodes)
    .where(and(eq(nodes.id, nodeId), eq(nodes.domain, m.domain ?? doc.domain)))
    .get();
  if (!node) {
    throw new RuleError(
      "unknown_node",
      `node ${nodeId} not in ${m.domain ?? doc.domain}`,
    );
  }
  await db
    .update(mentions)
    .set({ nodeId, status: "linked" })
    .where(eq(mentions.id, mentionId));
  await log(db, actor, "mention.link", "mention", mentionId, { nodeId });
}

export function linkMentions(
  db: DB,
  actor: string,
  ids: number[],
  nodeId: number,
): Promise<BatchResult> {
  return batch(ids, (id) => linkOne(db, actor, id, nodeId));
}

export function createNodesForMentions(
  db: DB,
  config: Config,
  actor: string,
  ids: number[],
  type: string,
  name?: string,
): Promise<BatchResult> {
  return batch(ids, async (id) => {
    const { mentions: m, documents: doc } = await requireMention(db, id);
    if (m.status !== "proposed") {
      throw new RuleError("already_reviewed", `mention ${id} is ${m.status}`);
    }
    const nodeName =
      name !== undefined && ids.length === 1 && name.trim() !== ""
        ? name.trim()
        : m.proposedName;
    const nodeId = await insertNode(db, config, {
      name: nodeName,
      domain: m.domain ?? doc.domain,
      type,
      aliases: [m.proposedName],
    });
    await db
      .update(mentions)
      .set({ nodeId, status: "linked" })
      .where(eq(mentions.id, id));
    await log(db, actor, "mention.create", "mention", id, {
      nodeId,
      name: nodeName,
      type,
    });
  });
}

export function discardMentions(
  db: DB,
  actor: string,
  ids: number[],
): Promise<BatchResult> {
  return batch(ids, async (id) => {
    const { mentions: m } = await requireMention(db, id);
    if (m.status !== "proposed") {
      throw new RuleError("already_reviewed", `mention ${id} is ${m.status}`);
    }
    await db
      .update(mentions)
      .set({ status: "rejected" })
      .where(eq(mentions.id, id));
    await db
      .update(claims)
      .set({ status: "rejected" })
      .where(
        and(
          eq(claims.status, "proposed"),
          or(eq(claims.subjectMentionId, id), eq(claims.objectMentionId, id)),
        ),
      );
    await log(db, actor, "mention.discard", "mention", id);
  });
}

export async function listClaims(
  db: DB,
  status: ReviewStatus = "proposed",
  page = 0,
) {
  const sm = alias(mentions, "sm");
  const om = alias(mentions, "om");
  const sn = alias(nodes, "sn");
  const on = alias(nodes, "on");
  const rows = await db
    .select({
      id: claims.id,
      typeDomain: claims.typeDomain,
      type: claims.type,
      confidence: claims.confidence,
      excerpt: claims.excerpt,
      status: claims.status,
      edgeId: claims.edgeId,
      hasPeriod: edgeTypes.hasPeriod,
      documentTitle: documents.title,
      documentOutlet: documents.outlet,
      documentPublished: documents.published,
      subjectMentionId: sm.id,
      subjectName: sm.proposedName,
      subjectLinked: sn.name,
      objectMentionId: om.id,
      objectName: om.proposedName,
      objectLinked: on.name,
    })
    .from(claims)
    .innerJoin(sm, eq(sm.id, claims.subjectMentionId))
    .innerJoin(om, eq(om.id, claims.objectMentionId))
    .leftJoin(sn, eq(sn.id, sm.nodeId))
    .leftJoin(on, eq(on.id, om.nodeId))
    .innerJoin(documents, eq(documents.id, claims.documentId))
    .innerJoin(
      edgeTypes,
      and(
        eq(edgeTypes.domain, claims.typeDomain),
        eq(edgeTypes.code, claims.type),
      ),
    )
    .where(eq(claims.status, status))
    .orderBy(desc(claims.id))
    .limit(100)
    .offset(page * 100);
  return rows;
}

async function confirmOne(
  db: DB,
  actor: string,
  id: number,
  validFrom?: string,
  validTo?: string,
): Promise<void> {
  const sm = alias(mentions, "sm");
  const om = alias(mentions, "om");
  const row = await db
    .select({
      claim: claims,
      subjectNode: sm.nodeId,
      objectNode: om.nodeId,
      hasPeriod: edgeTypes.hasPeriod,
    })
    .from(claims)
    .innerJoin(sm, eq(sm.id, claims.subjectMentionId))
    .innerJoin(om, eq(om.id, claims.objectMentionId))
    .innerJoin(
      edgeTypes,
      and(
        eq(edgeTypes.domain, claims.typeDomain),
        eq(edgeTypes.code, claims.type),
      ),
    )
    .where(eq(claims.id, id))
    .get();
  if (!row) throw new RuleError("not_found", `claim ${id} not found`);
  const { claim } = row;
  if (claim.status !== "proposed") {
    throw new RuleError("already_reviewed", `claim ${id} is ${claim.status}`);
  }
  if (row.subjectNode === null || row.objectNode === null) {
    throw new RuleError(
      "mentions_not_linked",
      `claim ${id} needs both mentions linked first`,
    );
  }
  if ((validFrom || validTo) && !row.hasPeriod) {
    throw new RuleError(
      "no_validity_period",
      `${claim.type} does not take a validity period`,
    );
  }

  const edgeId = await attachEvidence(
    db,
    claim,
    row.subjectNode,
    row.objectNode,
    {
      confidence: claim.confidence,
      reviewed: true,
      validFrom,
      validTo,
    },
  );
  await db
    .update(claims)
    .set({ status: "confirmed", edgeId })
    .where(eq(claims.id, id));
  await log(db, actor, "claim.confirm", "claim", id, { edgeId });
}

/**
 * The edge the claim states, created when the network lacks it, with the
 * claim's document as one more piece of its evidence.
 */
async function attachEvidence(
  db: DB,
  claim: typeof claims.$inferSelect,
  sourceId: number,
  targetId: number,
  opts: {
    confidence: string;
    reviewed: boolean;
    validFrom?: string;
    validTo?: string;
  },
): Promise<number> {
  const { validFrom, validTo } = opts;
  const edge = await db
    .select()
    .from(edges)
    .where(
      and(
        eq(edges.sourceId, sourceId),
        eq(edges.targetId, targetId),
        eq(edges.typeDomain, claim.typeDomain),
        eq(edges.type, claim.type),
      ),
    )
    .get();
  if (!edge) {
    return insertEdge(db, {
      sourceId,
      targetId,
      domain: claim.typeDomain,
      type: claim.type,
      validFrom,
      validTo,
      evidence: [
        {
          documentId: claim.documentId,
          confidence: opts.confidence,
          excerpt: claim.excerpt,
          reviewed: opts.reviewed,
        },
      ],
    });
  }
  const have = await db
    .select({ id: edgeEvidence.id, reviewed: edgeEvidence.reviewed })
    .from(edgeEvidence)
    .where(
      and(
        eq(edgeEvidence.edgeId, edge.id),
        eq(edgeEvidence.documentId, claim.documentId),
      ),
    )
    .get();
  if (have && opts.reviewed && !have.reviewed) {
    await db
      .update(edgeEvidence)
      .set({ reviewed: true, confidence: opts.confidence })
      .where(eq(edgeEvidence.id, have.id));
  } else if (!have) {
    await db.insert(edgeEvidence).values({
      edgeId: edge.id,
      documentId: claim.documentId,
      confidenceDomain: claim.typeDomain,
      confidence: opts.confidence,
      excerpt: claim.excerpt,
      reviewed: opts.reviewed,
    });
  }
  if (validFrom !== undefined || validTo !== undefined) {
    await db
      .update(edges)
      .set({
        validFrom: validFrom ?? edge.validFrom,
        validTo: validTo ?? edge.validTo,
      })
      .where(eq(edges.id, edge.id));
  }
  return edge.id;
}

export function confirmClaims(
  db: DB,
  actor: string,
  ids: number[],
  validFrom?: string,
  validTo?: string,
): Promise<BatchResult> {
  return batch(ids, (id) => confirmOne(db, actor, id, validFrom, validTo));
}

export function rejectClaims(
  db: DB,
  actor: string,
  ids: number[],
): Promise<BatchResult> {
  return batch(ids, async (id) => {
    const claim = await db
      .select({ status: claims.status })
      .from(claims)
      .where(eq(claims.id, id))
      .get();
    if (!claim) throw new RuleError("not_found", `claim ${id} not found`);
    if (claim.status !== "proposed") {
      throw new RuleError("already_reviewed", `claim ${id} is ${claim.status}`);
    }
    await db
      .update(claims)
      .set({ status: "rejected" })
      .where(eq(claims.id, id));
    await log(db, actor, "claim.reject", "claim", id);
  });
}

export type Resolution = {
  linked: number;
  created: number;
  facts: number;
  left: number;
};

/**
 * The harvest's machine pass over one stored story: link each proposed
 * mention to the domain node it names, create a node for a mention a claim
 * needs, and add each claim with two linked ends to the network as
 * unreviewed evidence at the domain's weakest confidence level. What it
 * cannot settle stays proposed for a reviewer.
 */
export async function resolveDocument(
  db: DB,
  config: Config,
  actor: string,
  documentId: number,
  domain: string,
): Promise<Resolution> {
  const result: Resolution = { linked: 0, created: 0, facts: 0, left: 0 };
  const docClaims = await db
    .select()
    .from(claims)
    .where(
      and(
        eq(claims.documentId, documentId),
        eq(claims.typeDomain, domain),
        eq(claims.status, "proposed"),
      ),
    );
  const needed = new Set(
    docClaims.flatMap((c) => [c.subjectMentionId, c.objectMentionId]),
  );
  const docMentions = (
    await db
      .select({ mention: mentions, docDomain: documents.domain })
      .from(mentions)
      .innerJoin(documents, eq(documents.id, mentions.documentId))
      .where(eq(mentions.documentId, documentId))
  ).filter((r) => (r.mention.domain ?? r.docDomain) === domain);

  const nodeOf = new Map<number, number>();
  for (const { mention: m } of docMentions) {
    if (m.nodeId !== null) nodeOf.set(m.id, m.nodeId);
    if (m.status !== "proposed") continue;
    let nodeId = await matchNode(db, domain, m.proposedName, m.proposedType);
    if (nodeId !== null) {
      result.linked++;
    } else if (needed.has(m.id) && m.proposedType) {
      nodeId = await machineNode(
        db,
        config,
        domain,
        m.proposedName,
        m.proposedType,
      );
      if (nodeId !== null) result.created++;
    }
    if (nodeId === null) continue;
    nodeOf.set(m.id, nodeId);
    await db
      .update(mentions)
      .set({ nodeId, status: "linked" })
      .where(eq(mentions.id, m.id));
  }

  const weakest = await db
    .select({ code: confidenceLevels.code })
    .from(confidenceLevels)
    .where(eq(confidenceLevels.domain, domain))
    .orderBy(desc(confidenceLevels.rank))
    .limit(1)
    .get();
  for (const claim of docClaims) {
    const source = nodeOf.get(claim.subjectMentionId);
    const target = nodeOf.get(claim.objectMentionId);
    if (
      !weakest ||
      source === undefined ||
      target === undefined ||
      source === target
    ) {
      result.left++;
      continue;
    }
    try {
      const edgeId = await attachEvidence(db, claim, source, target, {
        confidence: weakest.code,
        reviewed: false,
      });
      await db
        .update(claims)
        .set({ status: "confirmed", edgeId })
        .where(eq(claims.id, claim.id));
      result.facts++;
    } catch (err) {
      if (!(err instanceof RuleError)) throw err;
      result.left++;
    }
  }
  await log(db, actor, "document.resolve", "document", documentId, {
    domain,
    ...result,
  });
  return result;
}

/**
 * The one node of the domain whose name or alias is the mention's name,
 * preferring the mention's type when the name is shared. SQLite's lower()
 * folds ASCII only, so "Á" and "á" still differ.
 */
async function matchNode(
  db: DB,
  domain: string,
  name: string,
  type: string | null,
): Promise<number | null> {
  // Two arms, so each one probes its lower() index; an OR across a join scans.
  const rows = await union(
    db
      .select({ id: nodes.id, type: nodes.type })
      .from(nodes)
      .where(
        and(
          eq(nodes.domain, domain),
          sql`lower(${nodes.name}) = lower(${name})`,
        ),
      ),
    db
      .select({ id: nodes.id, type: nodes.type })
      .from(aliases)
      .innerJoin(nodes, eq(nodes.id, aliases.nodeId))
      .where(
        and(
          eq(nodes.domain, domain),
          sql`lower(${aliases.alias}) = lower(${name})`,
        ),
      ),
  );
  const sameType = rows.filter((r) => r.type === type);
  if (sameType.length === 1) return sameType[0]!.id;
  return rows.length === 1 ? rows[0]!.id : null;
}

/** A node for the mention, or null when the domain's rules refuse it. */
async function machineNode(
  db: DB,
  config: Config,
  domain: string,
  name: string,
  type: string,
): Promise<number | null> {
  const aliasFree = (await aliasOwner(db, name)) === null;
  try {
    return await insertNode(db, config, {
      name,
      domain,
      type,
      aliases: aliasFree ? [name] : [],
    });
  } catch (err) {
    if (!(err instanceof RuleError)) throw err;
    return null;
  }
}

/** Stories of the domain after the cursor that still hold proposed claims. */
export async function unresolvedDocuments(
  db: DB,
  domain: string,
  after: number,
  limit: number,
): Promise<number[]> {
  const rows = await db
    .selectDistinct({ id: claims.documentId })
    .from(claims)
    .where(
      and(
        eq(claims.typeDomain, domain),
        eq(claims.status, "proposed"),
        sql`${claims.documentId} > ${after}`,
      ),
    )
    .orderBy(claims.documentId)
    .limit(limit);
  return rows.map((r) => r.id);
}

export async function listUnreviewedEvidence(
  db: DB,
  domain?: string,
  page = 0,
) {
  const sn = alias(nodes, "sn");
  const tn = alias(nodes, "tn");
  return db
    .select({
      id: edgeEvidence.id,
      edgeId: edges.id,
      domain: edges.typeDomain,
      type: edges.type,
      sourceName: sn.name,
      targetName: tn.name,
      confidence: edgeEvidence.confidence,
      suggested: sql<
        string | null
      >`(select c.confidence from claims c where c.edge_id = ${edges.id} and c.document_id = ${edgeEvidence.documentId} limit 1)`,
      excerpt: edgeEvidence.excerpt,
      documentId: documents.id,
      documentRef: documents.ref,
      documentTitle: documents.title,
      documentOutlet: documents.outlet,
      documentPublished: documents.published,
    })
    .from(edgeEvidence)
    .innerJoin(edges, eq(edges.id, edgeEvidence.edgeId))
    .innerJoin(sn, eq(sn.id, edges.sourceId))
    .innerJoin(tn, eq(tn.id, edges.targetId))
    .leftJoin(documents, eq(documents.id, edgeEvidence.documentId))
    .where(
      and(
        eq(edgeEvidence.reviewed, false),
        domain ? eq(edges.typeDomain, domain) : undefined,
      ),
    )
    .orderBy(desc(edgeEvidence.id))
    .limit(100)
    .offset(page * 100);
}

async function requireUnreviewed(db: DB, id: number) {
  const row = await db
    .select()
    .from(edgeEvidence)
    .where(eq(edgeEvidence.id, id))
    .get();
  if (!row) throw new RuleError("not_found", `evidence ${id} not found`);
  if (row.reviewed) {
    throw new RuleError("already_reviewed", `evidence ${id} is reviewed`);
  }
  return row;
}

/**
 * Marks machine evidence as reviewed. Without a confidence, each row takes
 * the level its claim proposed, when the domain defines it.
 */
export function validateEvidence(
  db: DB,
  actor: string,
  ids: number[],
  confidence?: string,
): Promise<BatchResult> {
  return batch(ids, async (id) => {
    const row = await requireUnreviewed(db, id);
    const suggested =
      row.documentId === null
        ? undefined
        : (
            await db
              .select({ confidence: claims.confidence })
              .from(claims)
              .where(
                and(
                  eq(claims.edgeId, row.edgeId),
                  eq(claims.documentId, row.documentId),
                ),
              )
              .get()
          )?.confidence;
    const wanted = confidence ?? suggested;
    const level = wanted
      ? await db
          .select({ code: confidenceLevels.code })
          .from(confidenceLevels)
          .where(
            and(
              eq(confidenceLevels.domain, row.confidenceDomain),
              eq(confidenceLevels.code, wanted),
            ),
          )
          .get()
      : undefined;
    if (confidence && !level) {
      throw new RuleError(
        "unknown_confidence",
        `${row.confidenceDomain} does not define confidence ${confidence}`,
      );
    }
    const code = level?.code ?? row.confidence;
    await db
      .update(edgeEvidence)
      .set({ reviewed: true, confidence: code })
      .where(eq(edgeEvidence.id, id));
    await log(db, actor, "evidence.validate", "evidence", id, {
      edgeId: row.edgeId,
      confidence: code,
    });
  });
}

/**
 * Removes machine evidence a reviewer finds wrong: its claims become
 * rejected, and an edge left without evidence leaves the network.
 */
export function rejectEvidence(
  db: DB,
  actor: string,
  ids: number[],
): Promise<BatchResult> {
  return batch(ids, async (id) => {
    const row = await requireUnreviewed(db, id);
    const stmts: BatchItem<"sqlite">[] = [];
    if (row.documentId !== null) {
      stmts.push(
        db
          .update(claims)
          .set({ status: "rejected", edgeId: null })
          .where(
            and(
              eq(claims.edgeId, row.edgeId),
              eq(claims.documentId, row.documentId),
            ),
          ),
      );
    }
    stmts.push(
      db.delete(edgeEvidence).where(eq(edgeEvidence.id, id)),
      db
        .update(claims)
        .set({ edgeId: null })
        .where(
          and(
            eq(claims.edgeId, row.edgeId),
            sql`not exists (select 1 from edge_evidence ee where ee.edge_id = ${row.edgeId})`,
          ),
        ),
      db
        .delete(edges)
        .where(
          and(
            eq(edges.id, row.edgeId),
            sql`not exists (select 1 from edge_evidence ee where ee.edge_id = ${row.edgeId})`,
          ),
        ),
      db.insert(reviewLog).values({
        actor,
        action: "evidence.reject",
        objectType: "evidence",
        objectId: String(id),
        detail: JSON.stringify({
          edgeId: row.edgeId,
          documentId: row.documentId,
        }),
      }),
    );
    await db.batch(stmts as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  });
}

export async function mergeCandidates(db: DB) {
  const allNodes = await db
    .select({ id: nodes.id, name: nodes.name, domain: nodes.domain })
    .from(nodes);
  const aliasRows = await db
    .select({ nodeId: aliases.nodeId, alias: aliases.alias })
    .from(aliases);
  const byTerm = new Map<string, Map<string, Set<number>>>();
  const add = (term: string, domain: string, id: number) => {
    let d = byTerm.get(term);
    if (!d) byTerm.set(term, (d = new Map()));
    let s = d.get(domain);
    if (!s) d.set(domain, (s = new Set()));
    s.add(id);
  };
  for (const n of allNodes) add(normalize(n.name), n.domain, n.id);
  for (const a of aliasRows) {
    const owner = allNodes.find((n) => n.id === a.nodeId);
    if (owner) add(normalize(a.alias), owner.domain, a.nodeId);
  }
  const pairs = new Map<string, { aId: number; bId: number; shared: string }>();
  for (const [term, domains] of byTerm) {
    for (const ids of domains.values()) {
      const list = [...ids];
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const pair = [list[i]!, list[j]!].sort((x, y) => x - y);
          const a = pair[0]!;
          const b = pair[1]!;
          const key = `${a}:${b}`;
          const existing = pairs.get(key);
          pairs.set(key, {
            aId: a,
            bId: b,
            shared: existing ? `${existing.shared}, ${term}` : term,
          });
        }
      }
    }
  }
  const byId = new Map(allNodes.map((n) => [n.id, n]));
  return [...pairs.values()].slice(0, 100).map((p) => ({
    a: byId.get(p.aId)!,
    b: byId.get(p.bId)!,
    shared: p.shared,
  }));
}
export async function mergeNodes(
  db: DB,
  actor: string,
  mergedId: number,
  survivorId: number,
): Promise<void> {
  if (mergedId === survivorId) {
    throw new RuleError("same_node", "a node cannot merge into itself");
  }
  const [merged, survivor] = await Promise.all([
    db.select().from(nodes).where(eq(nodes.id, mergedId)).get(),
    db.select().from(nodes).where(eq(nodes.id, survivorId)).get(),
  ]);
  if (!merged || !survivor) {
    throw new RuleError("not_found", "one of the nodes does not exist");
  }
  if (merged.domain !== survivor.domain) {
    throw new RuleError("cross_domain", "merges only join nodes of one domain");
  }

  // D1 has no BEGIN/SAVEPOINT; a single batch is the atomic unit, so all
  // reads run first and every write goes into one db.batch.
  const stmts: BatchItem<"sqlite">[] = [];
  const plannedEvidence = new Set<string>();

  const movedEdges = await db
    .select()
    .from(edges)
    .where(or(eq(edges.sourceId, mergedId), eq(edges.targetId, mergedId)));
  for (const e of movedEdges) {
    const sourceId = e.sourceId === mergedId ? survivorId : e.sourceId;
    const targetId = e.targetId === mergedId ? survivorId : e.targetId;
    if (sourceId === targetId) {
      // self-loop after the merge: the edge goes, and confirmed claims that
      // cite it lose edge_id rather than violate the FK
      stmts.push(
        db.update(claims).set({ edgeId: null }).where(eq(claims.edgeId, e.id)),
        db.delete(edges).where(eq(edges.id, e.id)),
      );
      continue;
    }
    const existing = await db
      .select()
      .from(edges)
      .where(
        and(
          eq(edges.sourceId, sourceId),
          eq(edges.targetId, targetId),
          eq(edges.typeDomain, e.typeDomain),
          eq(edges.type, e.type),
        ),
      )
      .get();
    if (!existing) {
      stmts.push(
        db.update(edges).set({ sourceId, targetId }).where(eq(edges.id, e.id)),
      );
      continue;
    }
    const evRows = await db
      .select()
      .from(edgeEvidence)
      .where(eq(edgeEvidence.edgeId, e.id));
    for (const ev of evRows) {
      const key = `${existing.id}:${ev.documentId ?? "\0"}`;
      const kept = { id: edgeEvidence.id, reviewed: edgeEvidence.reviewed };
      const dup =
        plannedEvidence.has(key) ||
        (ev.documentId === null
          ? await db
              .select(kept)
              .from(edgeEvidence)
              .where(
                and(
                  eq(edgeEvidence.edgeId, existing.id),
                  isNull(edgeEvidence.documentId),
                ),
              )
              .get()
          : await db
              .select(kept)
              .from(edgeEvidence)
              .where(
                and(
                  eq(edgeEvidence.edgeId, existing.id),
                  eq(edgeEvidence.documentId, ev.documentId),
                ),
              )
              .get());
      if (dup) {
        if (typeof dup === "object" && ev.reviewed && !dup.reviewed) {
          stmts.push(
            db
              .update(edgeEvidence)
              .set({ reviewed: true, confidence: ev.confidence })
              .where(eq(edgeEvidence.id, dup.id)),
          );
        }
        stmts.push(db.delete(edgeEvidence).where(eq(edgeEvidence.id, ev.id)));
      } else {
        plannedEvidence.add(key);
        stmts.push(
          db
            .update(edgeEvidence)
            .set({ edgeId: existing.id })
            .where(eq(edgeEvidence.id, ev.id)),
        );
      }
    }
    stmts.push(
      db
        .update(claims)
        .set({ edgeId: existing.id })
        .where(eq(claims.edgeId, e.id)),
      db.delete(edges).where(eq(edges.id, e.id)),
    );
  }

  const mergedAliases = await db
    .select()
    .from(aliases)
    .where(eq(aliases.nodeId, mergedId));
  for (const a of mergedAliases) {
    const dup = await db
      .select({ id: aliases.id })
      .from(aliases)
      .where(
        and(
          eq(aliases.nodeId, survivorId),
          sql`lower(${aliases.alias}) = lower(${a.alias})`,
        ),
      )
      .get();
    stmts.push(
      dup
        ? db.delete(aliases).where(eq(aliases.id, a.id))
        : db
            .update(aliases)
            .set({ nodeId: survivorId })
            .where(eq(aliases.id, a.id)),
    );
  }

  stmts.push(
    db
      .update(nodeAttributes)
      .set({ nodeId: survivorId })
      .where(eq(nodeAttributes.nodeId, mergedId)),
    db
      .update(mentions)
      .set({ nodeId: survivorId })
      .where(eq(mentions.nodeId, mergedId)),
    db.delete(nodes).where(eq(nodes.id, mergedId)),
    db.insert(reviewLog).values({
      actor,
      action: "node.merge",
      objectType: "node",
      objectId: String(survivorId),
      detail: JSON.stringify({ mergedId, mergedName: merged.name }),
    }),
  );
  await db.batch(stmts as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
}

export async function reviewDocuments(
  db: DB,
  q?: string,
  pending = false,
  page = 0,
) {
  const counts = {
    mentions: sql<number>`(select count(*) from mentions m where m.document_id = ${documents.id})`,
    mentionsPending: sql<number>`(select count(*) from mentions m where m.document_id = ${documents.id} and m.status = 'proposed')`,
    claims: sql<number>`(select count(*) from claims c where c.document_id = ${documents.id})`,
    claimsPending: sql<number>`(select count(*) from claims c where c.document_id = ${documents.id} and c.status = 'proposed')`,
    evidence: sql<number>`(select count(*) from edge_evidence ee where ee.document_id = ${documents.id})`,
  };
  const conds = [];
  if (q) conds.push(like(documents.title, `%${q}%`));
  if (pending) {
    conds.push(sql`(${counts.mentionsPending} + ${counts.claimsPending}) > 0`);
  }
  return db
    .select({
      id: documents.id,
      ref: documents.ref,
      title: documents.title,
      outlet: documents.outlet,
      published: documents.published,
      restricted: documents.restricted,
      domain: documents.domain,
      ...counts,
    })
    .from(documents)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(documents.published), desc(documents.id))
    .limit(100)
    .offset(page * 100);
}

export async function documentEvidenceCount(
  db: DB,
  documentId: number,
): Promise<number> {
  const row = await db
    .select({ n: sql<number>`count(*)` })
    .from(edgeEvidence)
    .where(eq(edgeEvidence.documentId, documentId))
    .get();
  return row?.n ?? 0;
}

export async function deleteDocument(
  db: DB,
  actor: string,
  documentId: number,
): Promise<void> {
  const doc = await db
    .select()
    .from(documents)
    .where(eq(documents.id, documentId))
    .get();
  if (!doc)
    throw new RuleError("not_found", `document ${documentId} not found`);
  const machineEdges = (
    await db
      .select({ edgeId: edgeEvidence.edgeId })
      .from(edgeEvidence)
      .where(
        and(
          eq(edgeEvidence.documentId, documentId),
          eq(edgeEvidence.reviewed, false),
        ),
      )
  ).map((r) => r.edgeId);
  const emptyEdge = sql`not exists (select 1 from edge_evidence ee where ee.edge_id = ${edges.id})`;
  await db.batch([
    db.delete(claims).where(eq(claims.documentId, documentId)),
    db.delete(mentions).where(eq(mentions.documentId, documentId)),
    db
      .delete(edgeEvidence)
      .where(
        and(
          eq(edgeEvidence.documentId, documentId),
          eq(edgeEvidence.reviewed, false),
        ),
      ),
    db.delete(edges).where(and(inArray(edges.id, machineEdges), emptyEdge)),
    db
      .update(edgeEvidence)
      .set({ documentId: null })
      .where(eq(edgeEvidence.documentId, documentId)),
    db
      .update(nodeAttributes)
      .set({ documentId: null })
      .where(eq(nodeAttributes.documentId, documentId)),
    db
      .insert(documentExclusions)
      .values({ ref: doc.ref, deletedBy: actor })
      .onConflictDoNothing(),
    db.delete(documents).where(eq(documents.id, documentId)),
    db.insert(reviewLog).values({
      actor,
      action: "document.delete",
      objectType: "document",
      objectId: String(documentId),
      detail: JSON.stringify({ ref: doc.ref }),
    }),
  ]);
}

const CLOSED_COLUMNS = ["titulo", "texto", "fecha", "fuente"] as const;

export type UploadResult = {
  added: number;
  skipped: number;
  errors: { row: number; message: string }[];
};

export async function uploadClosedDocuments(
  db: DB,
  actor: string,
  domain: string,
  csvText: string,
): Promise<UploadResult> {
  let rows: Record<string, string>[];
  try {
    rows = parse(csvText, {
      columns: (header: string[]) =>
        header.map((h: string) => h.trim().toLowerCase()),
      skipEmptyLines: true,
      trim: true,
    }) as Record<string, string>[];
  } catch (err) {
    throw new RuleError(
      "invalid_csv",
      err instanceof Error ? err.message : String(err),
    );
  }
  for (const col of CLOSED_COLUMNS.slice(0, 2)) {
    if (rows.length > 0 && !(col in rows[0]!)) {
      throw new RuleError(
        "missing_column",
        `the CSV needs a ${col} column (titulo, texto, fecha, fuente)`,
      );
    }
  }

  const result: UploadResult = { added: 0, skipped: 0, errors: [] };
  for (const [i, row] of rows.entries()) {
    const line = i + 2;
    const title = row["titulo"]?.trim();
    const text = row["texto"]?.trim();
    if (!title || !text) {
      result.errors.push({
        row: line,
        message: "titulo y texto son obligatorios",
      });
      continue;
    }
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(text),
    );
    const hex = [...new Uint8Array(digest)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const ref = `closed:${hex}`;
    const exists = await db
      .select({ id: documents.id })
      .from(documents)
      .where(eq(documents.ref, ref))
      .get();
    if (exists) {
      result.skipped++;
      continue;
    }
    try {
      await getOrCreateDocument(db, {
        ref,
        outlet: row["fuente"] || undefined,
        published: row["fecha"] || undefined,
        title,
        domain,
        restricted: true,
        text,
      });
      result.added++;
    } catch (err) {
      result.errors.push({
        row: line,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }
  await log(db, actor, "document.upload", "document", domain, result);
  return result;
}

export async function reviewSummary(db: DB) {
  const n = async (q: Promise<{ c: number } | undefined>) => (await q)?.c ?? 0;
  const [m, c, d, e] = await Promise.all([
    n(
      db
        .select({ c: sql<number>`count(*)` })
        .from(mentions)
        .where(eq(mentions.status, "proposed"))
        .get(),
    ),
    n(
      db
        .select({ c: sql<number>`count(*)` })
        .from(claims)
        .where(eq(claims.status, "proposed"))
        .get(),
    ),
    n(
      db
        .select({ c: sql<number>`count(*)` })
        .from(documents)
        .where(
          sql`(select count(*) from mentions m where m.document_id = ${documents.id} and m.status='proposed') +
              (select count(*) from claims c2 where c2.document_id = ${documents.id} and c2.status='proposed') > 0`,
        )
        .get(),
    ),
    n(
      db
        .select({ c: sql<number>`count(*)` })
        .from(edgeEvidence)
        .where(eq(edgeEvidence.reviewed, false))
        .get(),
    ),
  ]);
  return {
    mentions: m,
    claims: c,
    documents: d,
    evidence: e,
    merges: (await mergeCandidates(db)).length,
  };
}
