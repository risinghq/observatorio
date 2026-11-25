import type { BatchItem } from "drizzle-orm/batch";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { parse } from "yaml";
import { z } from "zod";

import { catalogs as embeddedCatalogs } from "./catalogs.generated.ts";
import type { AppDatabase } from "./db/index.ts";
import { confidenceLevels, edgeTypes, nodeTypes, views } from "./db/schema.ts";

// Every code carries the Spanish `name` the web and the export show. A code
// that two catalogs share must carry the same name in both.
const catalogSchema = z.object({
  domain: z.string().min(1),
  name: z.string().min(1),
  node_types: z
    .array(
      z.object({
        code: z.string().min(1),
        name: z.string().min(1),
        parent: z.string().nullish(),
        prefix: z.string().min(1),
        colour: z.string().min(1),
        is_person: z.boolean().default(false),
      }),
    )
    .default([]),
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

export type Catalog = z.infer<typeof catalogSchema>;

export function parseCatalog(source: string): Catalog {
  return catalogSchema.parse(parse(source));
}

// One batch per catalog: a round trip per row made each load take seconds
// over D1.
export async function loadCatalog(
  db: AppDatabase,
  catalog: Catalog,
): Promise<void> {
  const domain = catalog.domain;
  const upserts: BatchItem<"sqlite">[] = [];
  for (const t of catalog.node_types) {
    const row = {
      parent: t.parent ?? null,
      prefix: t.prefix,
      colour: t.colour,
      isPerson: t.is_person,
    };
    upserts.push(
      db
        .insert(nodeTypes)
        .values({ domain, code: t.code, ...row })
        .onConflictDoUpdate({
          target: [nodeTypes.domain, nodeTypes.code],
          set: row,
        }),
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
  if (upserts.length > 0) {
    await db.batch(upserts as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  }
}

export async function loadCatalogFile(
  db: AppDatabase,
  path: string,
): Promise<string> {
  const catalog = parseCatalog(await readFile(path, "utf8"));
  validateCatalog(catalog);
  await loadCatalog(db, catalog);
  return catalog.domain;
}

export async function loadCatalogDir(
  db: AppDatabase,
  dir: string | null,
): Promise<string[]> {
  if (!dir) {
    const domains: string[] = [];
    for (const c of embeddedCatalogs) {
      const catalog = parseCatalog(c.yaml);
      validateCatalog(catalog);
      await loadCatalog(db, catalog);
      domains.push(catalog.domain);
    }
    return domains;
  }
  const files = (await readdir(dir))
    .filter((f) => f.endsWith(".yaml") || f.endsWith(".yml"))
    .sort();
  const domains: string[] = [];
  for (const f of files) {
    domains.push(await loadCatalogFile(db, join(dir, f)));
  }
  return domains;
}

export function validateCatalog(catalog: Catalog): void {
  const codes = new Set(catalog.node_types.map((t) => t.code));
  for (const t of catalog.node_types) {
    if (t.parent && !codes.has(t.parent)) {
      throw new Error(
        `catalog ${catalog.domain}: node type ${t.code} has unknown parent ${t.parent}`,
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
            `catalog ${catalog.domain}: edge type ${e.code} ${side} type ${t} is not a node type`,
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

export type CatalogNames = {
  domains: Record<string, string>;
  types: Record<string, string>;
  edges: Record<string, string>;
  confidence: Record<string, string>;
};

/** The Spanish name of every code across the catalogs, one name per code. */
export function catalogNames(catalogs: Catalog[]): CatalogNames {
  const names: CatalogNames = {
    domains: {},
    types: {},
    edges: {},
    confidence: {},
  };
  const put = (
    kind: keyof CatalogNames,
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

  for (const c of catalogs) {
    put("domains", c.domain, c.domain, c.name);
    for (const t of c.node_types) put("types", c.domain, t.code, t.name);
    for (const e of c.edge_types) put("edges", c.domain, e.code, e.name);
    for (const l of c.confidence_levels) {
      put("confidence", c.domain, l.code, l.name);
    }
  }
  return names;
}
