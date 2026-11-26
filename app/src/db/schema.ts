import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const REVIEW_STATUSES = [
  "proposed",
  "linked",
  "confirmed",
  "rejected",
] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const USER_ROLES = ["reader", "analyst", "supervisor", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];

// One vocabulary of node types for every domain (catalogs/types.yaml).
export const nodeTypes = sqliteTable(
  "node_types",
  {
    code: text("code").primaryKey(),
    parent: text("parent"),
    prefix: text("prefix").notNull(),
    colour: text("colour").notNull(),
    isPerson: integer("is_person", { mode: "boolean" })
      .notNull()
      .default(false),
  },
  (t) => [
    foreignKey({
      columns: [t.parent],
      foreignColumns: [t.code],
    }),
  ],
);

// The node types a domain extracts and draws.
export const domainNodeTypes = sqliteTable(
  "domain_node_types",
  {
    domain: text("domain").notNull(),
    code: text("code")
      .notNull()
      .references(() => nodeTypes.code),
  },
  (t) => [primaryKey({ columns: [t.domain, t.code] })],
);

export const edgeTypes = sqliteTable(
  "edge_types",
  {
    domain: text("domain").notNull(),
    code: text("code").notNull(),
    sourceTypes: text("source_types", { mode: "json" })
      .$type<string[]>()
      .notNull(),
    targetTypes: text("target_types", { mode: "json" })
      .$type<string[]>()
      .notNull(),
    directed: integer("directed", { mode: "boolean" }).notNull().default(true),
    hasPeriod: integer("has_period", { mode: "boolean" })
      .notNull()
      .default(false),
    definition: text("definition").notNull().default(""),
  },
  (t) => [primaryKey({ columns: [t.domain, t.code] })],
);

export const confidenceLevels = sqliteTable(
  "confidence_levels",
  {
    domain: text("domain").notNull(),
    code: text("code").notNull(),
    rank: integer("rank").notNull(),
    criterion: text("criterion").notNull().default(""),
    lineStyle: text("line_style").notNull().default("solid"),
  },
  (t) => [
    primaryKey({ columns: [t.domain, t.code] }),
    unique("confidence_levels_domain_rank").on(t.domain, t.rank),
  ],
);

// A saved view of a domain (a UBA): the page that sums up its network and, when
// SIDPOL counts the same crime, the official monthly series beside it.
export const views = sqliteTable(
  "views",
  {
    domain: text("domain").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    series: text("series"),
    position: integer("position").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.domain, t.code] })],
);

export const documents = sqliteTable(
  "documents",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ref: text("ref").notNull().unique(),
    outlet: text("outlet"),
    published: text("published"),
    title: text("title").notNull(),
    summary: text("summary"),
    domain: text("domain").notNull(),
    restricted: integer("restricted", { mode: "boolean" })
      .notNull()
      .default(false),
    text: text("text"),
  },
  (t) => [index("documents_domain").on(t.domain)],
);

export const documentDomains = sqliteTable(
  "document_domains",
  {
    documentId: integer("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    domain: text("domain").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.documentId, t.domain] }),
    index("document_domains_domain").on(t.domain),
  ],
);

export const harvestOutcomes = sqliteTable(
  "harvest_outcomes",
  {
    ref: text("ref").notNull(),
    domain: text("domain").notNull(),
    status: text("status", { enum: ["stored", "skipped"] }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.ref, t.domain] })],
);

// A node has no domain. It belongs to a domain through that domain's edges and
// the mentions that link to it, so one entity is one node across domains.
export const nodes = sqliteTable(
  "nodes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    type: text("type")
      .notNull()
      .references(() => nodeTypes.code),
    departamento: text("departamento"),
    ubigeo: text("ubigeo"),
    notes: text("notes"),
  },
  (t) => [index("nodes_name").on(sql`lower(${t.name})`)],
);

export const aliases = sqliteTable(
  "aliases",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    nodeId: integer("node_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
    alias: text("alias").notNull(),
  },
  (t) => [
    uniqueIndex("aliases_alias").on(sql`lower(${t.alias})`),
    index("aliases_node").on(t.nodeId),
  ],
);

// Pairs the dedupe pass judged as different real-world entities, so a later
// run does not propose them again.
export const nodeDistinct = sqliteTable(
  "node_distinct",
  {
    aId: integer("a_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
    bId: integer("b_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.aId, t.bId] }),
    check("node_distinct_order", sql`${t.aId} < ${t.bId}`),
  ],
);

export const nodeAttributes = sqliteTable(
  "node_attributes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    nodeId: integer("node_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: text("value").notNull(),
    documentId: integer("document_id").references(() => documents.id),
  },
  (t) => [index("node_attributes_node").on(t.nodeId)],
);

export const edges = sqliteTable(
  "edges",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sourceId: integer("source_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
    typeDomain: text("type_domain").notNull(),
    type: text("type").notNull(),
    targetId: integer("target_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
    validFrom: text("valid_from"),
    validTo: text("valid_to"),
  },
  (t) => [
    foreignKey({
      columns: [t.typeDomain, t.type],
      foreignColumns: [edgeTypes.domain, edgeTypes.code],
    }),
    uniqueIndex("edges_source_type_target").on(
      t.sourceId,
      t.typeDomain,
      t.type,
      t.targetId,
    ),
    index("edges_target").on(t.targetId),
  ],
);

export const edgeEvidence = sqliteTable(
  "edge_evidence",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    edgeId: integer("edge_id")
      .notNull()
      .references(() => edges.id, { onDelete: "cascade" }),
    documentId: integer("document_id").references(() => documents.id),
    confidenceDomain: text("confidence_domain").notNull(),
    confidence: text("confidence").notNull(),
    excerpt: text("excerpt").notNull().default(""),
    // False while only the harvest's machine pass vouches for the row; a
    // reviewer validates or rejects it (docs/review.md).
    reviewed: integer("reviewed", { mode: "boolean" }).notNull().default(true),
  },
  (t) => [
    foreignKey({
      columns: [t.confidenceDomain, t.confidence],
      foreignColumns: [confidenceLevels.domain, confidenceLevels.code],
    }),
    uniqueIndex("edge_evidence_edge_document").on(t.edgeId, t.documentId),
    index("edge_evidence_document").on(t.documentId),
  ],
);

export const mentions = sqliteTable(
  "mentions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    documentId: integer("document_id")
      .notNull()
      .references(() => documents.id),
    excerpt: text("excerpt").notNull().default(""),
    domain: text("domain"),
    proposedName: text("proposed_name").notNull(),
    proposedType: text("proposed_type"),
    nodeId: integer("node_id").references(() => nodes.id),
    status: text("status", { enum: REVIEW_STATUSES })
      .notNull()
      .default("proposed"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    check(
      "mentions_status",
      sql`${t.status} in ('proposed','linked','confirmed','rejected')`,
    ),
    index("mentions_document_status").on(t.documentId, t.status),
    index("mentions_status").on(t.status),
    index("mentions_node").on(t.nodeId),
  ],
);

export const claims = sqliteTable(
  "claims",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    documentId: integer("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    subjectMentionId: integer("subject_mention_id")
      .notNull()
      .references(() => mentions.id, { onDelete: "cascade" }),
    objectMentionId: integer("object_mention_id")
      .notNull()
      .references(() => mentions.id, { onDelete: "cascade" }),
    typeDomain: text("type_domain").notNull(),
    type: text("type").notNull(),
    confidence: text("confidence").notNull(),
    excerpt: text("excerpt").notNull().default(""),
    status: text("status", { enum: REVIEW_STATUSES })
      .notNull()
      .default("proposed"),
    edgeId: integer("edge_id").references(() => edges.id),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    foreignKey({
      columns: [t.typeDomain, t.type],
      foreignColumns: [edgeTypes.domain, edgeTypes.code],
    }),
    check(
      "claims_status",
      sql`${t.status} in ('proposed','linked','confirmed','rejected')`,
    ),
    index("claims_document_status").on(t.documentId, t.status),
    index("claims_status").on(t.status),
    index("claims_subject").on(t.subjectMentionId),
    index("claims_object").on(t.objectMentionId),
    index("claims_edge").on(t.edgeId),
  ],
);

export const documentExclusions = sqliteTable("document_exclusions", {
  ref: text("ref").primaryKey(),
  deletedBy: text("deleted_by").notNull(),
  deletedAt: text("deleted_at")
    .notNull()
    .default(sql`(datetime('now'))`),
});

// A feed item the harvest read and found off-domain, so no run reads it again.
export const harvestSkips = sqliteTable("harvest_skips", {
  ref: text("ref").primaryKey(),
  reason: text("reason").notNull(),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const reviewLog = sqliteTable("review_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  objectType: text("object_type").notNull(),
  objectId: text("object_id").notNull(),
  detail: text("detail"),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const users = sqliteTable(
  "users",
  {
    email: text("email").primaryKey(),
    name: text("name"),
    role: text("role", { enum: USER_ROLES }).notNull().default("reader"),
  },
  (t) => [
    check(
      "users_role",
      sql`${t.role} in ('reader','analyst','supervisor','admin')`,
    ),
  ],
);

// Sessions and invites store the SHA-256 of their token, so a read of the
// database cannot sign anyone in. Expiries are Unix milliseconds.
export const sessions = sqliteTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  email: text("email")
    .notNull()
    .references(() => users.email, { onDelete: "cascade" }),
  expiresAt: integer("expires_at").notNull(),
});

export const invites = sqliteTable("invites", {
  tokenHash: text("token_hash").primaryKey(),
  email: text("email")
    .notNull()
    .references(() => users.email, { onDelete: "cascade" }),
  expiresAt: integer("expires_at").notNull(),
});

// A WebAuthn credential. The id and public key are base64url; the public key
// is COSE-encoded, as the authenticator returned it.
export const passkeys = sqliteTable("passkeys", {
  id: text("id").primaryKey(),
  email: text("email")
    .notNull()
    .references(() => users.email, { onDelete: "cascade" }),
  publicKey: text("public_key").notNull(),
  counter: integer("counter").notNull(),
  transports: text("transports", { mode: "json" }).$type<string[]>().notNull(),
  createdAt: integer("created_at").notNull(),
  lastUsedAt: integer("last_used_at"),
});

// A WebAuthn challenge waiting for the browser's answer. Each is taken once.
export const challenges = sqliteTable("challenges", {
  id: text("id").primaryKey(),
  challenge: text("challenge").notNull(),
  expiresAt: integer("expires_at").notNull(),
});

// A feed or news sitemap the harvest reads. A sitemap reaches further back
// than a feed, so the harvest reads it only with --backfill. An admin pauses a
// source rather than deleting it.
export const sources = sqliteTable("sources", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  outlet: text("outlet").notNull(),
  url: text("url").notNull().unique(),
  backfill: integer("backfill", { mode: "boolean" }).notNull().default(false),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
});
