import { asc, count, eq, max } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";

import { requireRole, type AppEnv } from "./auth.ts";
import type { AppDatabase } from "./db/index.ts";
import { documents, reviewLog, sources } from "./db/schema.ts";

export type Source = typeof sources.$inferSelect;

const newSource = z.object({
  outlet: z.string().trim().min(1).max(200),
  url: z.url({ protocol: /^https?$/ }),
  backfill: z.boolean().default(false),
});

const sourceChange = z.object({ active: z.boolean() });

// The feeds a harvest run reads. Sitemaps join only a backfill run.
export async function harvestSources(
  db: AppDatabase,
  backfill: boolean,
): Promise<Source[]> {
  const rows = await db
    .select()
    .from(sources)
    .where(eq(sources.active, true))
    .orderBy(asc(sources.id));
  return backfill ? rows : rows.filter((s) => !s.backfill);
}

// Every source with what its outlet has given the network so far. Documents
// record the outlet, not the feed, so feeds of one outlet share the count.
async function listSources(db: AppDatabase) {
  const [rows, byOutlet] = await Promise.all([
    db.select().from(sources).orderBy(asc(sources.outlet), asc(sources.id)),
    db
      .select({
        outlet: documents.outlet,
        documents: count(),
        latest: max(documents.published),
      })
      .from(documents)
      .groupBy(documents.outlet),
  ]);
  const stats = new Map(byOutlet.map((r) => [r.outlet, r]));
  return rows.map((s) => ({
    ...s,
    documents: stats.get(s.outlet)?.documents ?? 0,
    latest: stats.get(s.outlet)?.latest ?? null,
  }));
}

// Mounted behind auth. Any member reads the list; an admin changes it.
export function sourceRoutes(db: AppDatabase): Hono<AppEnv> {
  const r = new Hono<AppEnv>();

  r.get("/", async (c) => c.json({ sources: await listSources(db) }));

  r.post("/", requireRole("admin"), async (c) => {
    const body = newSource.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    const [row] = await db
      .insert(sources)
      .values(body.data)
      .onConflictDoNothing()
      .returning();
    if (!row) return c.json({ error: "source_exists" }, 409);
    await log(db, c.get("user").email, "add_source", row.id, row.url);
    return c.json({ source: row }, 201);
  });

  r.patch("/:id{[0-9]+}", requireRole("admin"), async (c) => {
    const body = sourceChange.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    const id = Number(c.req.param("id"));
    const [row] = await db
      .update(sources)
      .set(body.data)
      .where(eq(sources.id, id))
      .returning();
    if (!row) return c.json({ error: "not_found" }, 404);
    const action = row.active ? "resume_source" : "pause_source";
    await log(db, c.get("user").email, action, id, row.url);
    return c.json({ source: row });
  });

  return r;
}

async function log(
  db: AppDatabase,
  actor: string,
  action: string,
  id: number,
  detail: string,
) {
  await db.insert(reviewLog).values({
    actor,
    action,
    objectType: "source",
    objectId: String(id),
    detail,
  });
}
