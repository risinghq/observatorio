import type { BatchItem } from "drizzle-orm/batch";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { parse } from "yaml";
import { z } from "zod";

import { catalogs as embeddedCatalogs } from "./catalogs.generated.ts";
import type { AppDatabase } from "./db/index.ts";
import {
  confidenceLevels,
  domainNodeTypes,
  edgeTypes,
  nodeTypes,
  views,
} from "./db/schema.ts";

/** The file that holds the node types every domain shares. */
export const TYPES_FILE = "types.yaml";

export type CatalogFile = { name: string; yaml: string };

const nodeTypeSchema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  parent: z.string().nullish(),
  prefix: z.string().min(1),
  colour: z.string().min(1),
  is_person: z.boolean().default(false),
});

export type NodeType = z.infer<typeof nodeTypeSchema>;

const typesSchema = z.object({ node_types: z.array(nodeTypeSchema).min(1) });

// Every code carries the Spanish `name` the web and the export show. A code
// that two catalogs share must carry the same name in both.
const domainSchema = z.object({
  domain: z.string().min(1),
  name: z.string().min(1),
  // The codes from types.yaml this domain extracts and draws.
  node_types: z.array(z.string().min(1)).default([]),
  edge_types: z
    .array(
      z.object({
        code: z.string().min(1),
        name: z.string().min(1),
        source: z.array(z.string()).min(1),
        target: z.array(z.string()).min(1),
        directed: z.boolean().default(true),
        period: z.boolean().default(false),
        definition: z.string().default(""),
      }),
    )
    .default([]),
  confidence_levels: z
    .array(
      z.object({
        code: z.string().min(1),
        name: z.string().min(1),
        rank: z.number().int().min(1),
        criterion: z.string().default(""),
        line_style: z.string().default("solid"),
      }),
    )
    .default([]),
  // What the harvest reads for this domain. Keywords and exclude terms are
  // accent-free, lowercase word starts; the description tells the model what
  // the domain covers and how to name what it extracts.
  harvest: z
    .object({
      description: z.string().min(1),
      keywords: z.array(z.string().min(1)).min(1),
      exclude: z.array(z.string().min(1)).default([]),
    })
    .optional(),
  // The domain's saved views, in the order the Vistas page lists them. `series`
  // names a SIDPOL modality exactly as the series index spells it.
  views: z
    .array(
      z.object({
        code: z.string().min(1),
        name: z.string().min(1),
        description: z.string().default(""),
        series: z.string().min(1).nullish(),
      }),
    )
    .default([]),
});

/** A domain catalog with its node type codes resolved to their definitions. */
export type Catalog = Omit<z.infer<typeof domainSchema>, "node_types"> & {
  node_types: NodeType[];
};

export type CatalogSet = { types: NodeType[]; catalogs: Catalog[] };

/** Parses and checks types.yaml and every domain catalog beside it. */
export function parseCatalogSet(files: CatalogFile[]): CatalogSet {
  const typesFile = files.find((f) => f.name === TYPES_FILE);
  if (!typesFile) throw new Error(`catalogs: ${TYPES_FILE} is missing`);
  const types = parseTypes(typesFile.yaml);
  const byCode = new Map(types.map((t) => [t.code, t]));
  const catalogs = files
    .filter((f) => f !== typesFile)
    .map((f) => {
      const raw = domainSchema.parse(parse(f.yaml));
      const catalog: Catalog = {
        ...raw,
        node_types: raw.node_types.map((code) => {
          const type = byCode.get(code);
          if (!type) {
            throw new Error(
              `catalog ${raw.domain}: node type ${code} is not in ${TYPES_FILE}`,
            );
          }
          return type;
        }),
      };
      validateCatalog(catalog);
      return catalog;
    });
  const domains = catalogs.map((c) => c.domain);
  if (new Set(domains).size !== domains.length) {
    throw new Error("catalogs: two catalogs share a domain");
  }
  return { types, catalogs };
}

// A parent comes before its children, so the rows insert in file order.
function parseTypes(source: string): NodeType[] {
  const types = typesSchema.parse(parse(source)).node_types;
  const seen = new Set<string>();
  for (const t of types) {
    if (seen.has(t.code)) {
      throw new Error(`${TYPES_FILE}: node type ${t.code} appears twice`);
    }
    if (t.parent && !seen.has(t.parent)) {
      throw new Error(
        `${TYPES_FILE}: node type ${t.code} has parent ${t.parent}, which is not listed before it`,
      );
    }
    seen.add(t.code);
  }
  return types;
}

function validateCatalog(catalog: Catalog): void {
  const codes = new Set(catalog.node_types.map((t) => t.code));
  for (const t of catalog.node_types) {
    if (t.parent && !codes.has(t.parent)) {
      throw new Error(
        `catalog ${catalog.domain}: node type ${t.code} needs its parent ${t.parent} in the list`,
      );
    }
  }
  for (const e of catalog.edge_types) {
    for (const [side, list] of [
      ["source", e.source],
      ["target", e.target],
    ] as const) {
      for (const t of list) {
        if (!codes.has(t)) {
          throw new Error(
            `catalog ${catalog.domain}: edge type ${e.code} ${side} type ${t} is not a node type of the domain`,
          );
        }
      }
    }
  }
  const ranks = catalog.confidence_levels.map((c) => c.rank);
  if (new Set(ranks).size !== ranks.length) {
    throw new Error(`catalog ${catalog.domain}: duplicate confidence ranks`);
  }
  const viewCodes = catalog.views.map((v) => v.code);
  if (new Set(viewCodes).size !== viewCodes.length) {
    throw new Error(`catalog ${catalog.domain}: duplicate view codes`);
  }
}

export async function readCatalogFiles(dir: string): Promise<CatalogFile[]> {
  const names = (await readdir(dir))
    .filter((f) => f.endsWith(".yaml") || f.endsWith(".yml"))
    .sort();
  return Promise.all(
    names.map(async (name) => ({
      name,
      yaml: await readFile(join(dir, name), "utf8"),
    })),
  );
}

// One batch for the whole set: a round trip per row made each load take
// seconds over D1. domain_node_types is rewritten whole, so a code a catalog
// drops leaves its domain.
export async function loadCatalogSet(
  db: AppDatabase,
  set: CatalogSet,
): Promise<string[]> {
  const upserts: BatchItem<"sqlite">[] = [];
  for (const t of set.types) {
    const row = {
      parent: t.parent ?? null,
      prefix: t.prefix,
      colour: t.colour,
      isPerson: t.is_person,
    };
    upserts.push(
      db
        .insert(nodeTypes)
        .values({ code: t.code, ...row })
        .onConflictDoUpdate({ target: nodeTypes.code, set: row }),
    );
  }
  upserts.push(db.delete(domainNodeTypes));
  for (const catalog of set.catalogs) {
    upserts.push(...catalogUpserts(db, catalog));
  }
  await db.batch(upserts as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  return set.catalogs.map((c) => c.domain);
}

function catalogUpserts(
  db: AppDatabase,
  catalog: Catalog,
): BatchItem<"sqlite">[] {
  const domain = catalog.domain;
  const upserts: BatchItem<"sqlite">[] = [];
  if (catalog.node_types.length > 0) {
    upserts.push(
      db
        .insert(domainNodeTypes)
        .values(catalog.node_types.map((t) => ({ domain, code: t.code }))),
    );
  }
  for (const e of catalog.edge_types) {
    const row = {
      sourceTypes: e.source,
      targetTypes: e.target,
      directed: e.directed,
      hasPeriod: e.period,
      definition: e.definition,
    };
    upserts.push(
      db
        .insert(edgeTypes)
        .values({ domain, code: e.code, ...row })
        .onConflictDoUpdate({
          target: [edgeTypes.domain, edgeTypes.code],
          set: row,
        }),
    );
  }
  for (const c of catalog.confidence_levels) {
    const row = {
      rank: c.rank,
      criterion: c.criterion,
      lineStyle: c.line_style,
    };
    upserts.push(
      db
        .insert(confidenceLevels)
        .values({ domain, code: c.code, ...row })
        .onConflictDoUpdate({
          target: [confidenceLevels.domain, confidenceLevels.code],
          set: row,
        }),
    );
  }
  for (const [position, v] of catalog.views.entries()) {
    const row = {
      name: v.name,
      description: v.description,
      series: v.series ?? null,
      position,
    };
    upserts.push(
      db
        .insert(views)
        .values({ domain, code: v.code, ...row })
        .onConflictDoUpdate({ target: [views.domain, views.code], set: row }),
    );
  }
  return upserts;
}

/** Loads the catalogs in `dir`, or the embedded ones when `dir` is null. */
export async function loadCatalogDir(
  db: AppDatabase,
  dir: string | null,
): Promise<string[]> {
  const files = dir ? await readCatalogFiles(dir) : embeddedCatalogs;
  return loadCatalogSet(db, parseCatalogSet(files));
}

export type CatalogNames = {
  domains: Record<string, string>;
  types: Record<string, string>;
  edges: Record<string, string>;
  confidence: Record<string, string>;
};

/** The Spanish name of every code across the catalogs, one name per code. */
export function catalogNames(set: CatalogSet): CatalogNames {
  const names: CatalogNames = {
    domains: {},
    types: Object.fromEntries(set.types.map((t) => [t.code, t.name])),
    edges: {},
    confidence: {},
  };
  const put = (
    kind: "domains" | "edges" | "confidence",
    domain: string,
    code: string,
    name: string,
  ) => {
    const known = names[kind][code];
    if (known !== undefined && known !== name) {
      throw new Error(
        `catalog ${domain}: ${code} is named "${name}" here and "${known}" in another catalog`,
      );
    }
    names[kind][code] = name;
  };

  for (const c of set.catalogs) {
    put("domains", c.domain, c.domain, c.name);
    for (const e of c.edge_types) put("edges", c.domain, e.code, e.name);
    for (const l of c.confidence_levels) {
      put("confidence", c.domain, l.code, l.name);
    }
  }
  return names;
}
