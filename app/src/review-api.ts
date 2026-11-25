import { Hono } from "hono";
import { z } from "zod";

import { hasRole, requireRole, type AppEnv } from "./auth.ts";
import type { Config } from "./config.ts";
import type { AppDatabase } from "./db/index.ts";
import {
  domainNodeTypes,
  type ReviewStatus,
  REVIEW_STATUSES,
} from "./db/schema.ts";
import { RuleError } from "./rules.ts";
import {
  confirmClaims,
  createNodesForMentions,
  deleteDocument,
  discardMentions,
  documentEvidenceCount,
  linkMentions,
  listClaims,
  listMentions,
  listUnreviewedEvidence,
  mentionCandidates,
  mergeCandidates,
  mergeNodes,
  rejectClaims,
  rejectEvidence,
  reviewDocuments,
  reviewSummary,
  uploadClosedDocuments,
  validateEvidence,
} from "./review.ts";
import { eq } from "drizzle-orm";

const idsSchema = z.object({ ids: z.array(z.number().int()).min(1).max(500) });

function status(c: { req: { query: (k: string) => string | undefined } }) {
  const s = c.req.query("status") ?? "proposed";
  return (REVIEW_STATUSES as readonly string[]).includes(s)
    ? (s as ReviewStatus)
    : "proposed";
}

function page(c: { req: { query: (k: string) => string | undefined } }) {
  const raw = c.req.query("page") ?? "0";
  if (!/^\d+$/.test(raw)) return 0;
  return Math.min(Number(raw), 10000);
}

export function createReviewApi(db: AppDatabase, config: Config): Hono<AppEnv> {
  const api = new Hono<AppEnv>();

  api.get("/summary", async (c) => c.json(await reviewSummary(db)));

  api.get("/mentions", async (c) =>
    c.json({ mentions: await listMentions(db, status(c), page(c)) }),
  );

  api.get("/mentions/:id/candidates", async (c) => {
    const candidates = await mentionCandidates(db, Number(c.req.param("id")));
    return c.json({ candidates });
  });

  api.post("/mentions/link", requireRole("analyst"), async (c) => {
    const body = idsSchema
      .extend({ nodeId: z.number().int() })
      .safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    return c.json(
      await linkMentions(
        db,
        c.get("user").email,
        body.data.ids,
        body.data.nodeId,
      ),
    );
  });

  api.post("/mentions/create", requireRole("analyst"), async (c) => {
    const body = idsSchema
      .extend({ type: z.string().min(1), name: z.string().optional() })
      .safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    return c.json(
      await createNodesForMentions(
        db,
        config,
        c.get("user").email,
        body.data.ids,
        body.data.type,
        body.data.name,
      ),
    );
  });

  api.post("/mentions/discard", requireRole("analyst"), async (c) => {
    const body = idsSchema.safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    return c.json(
      await discardMentions(db, c.get("user").email, body.data.ids),
    );
  });

  api.get("/claims", async (c) =>
    c.json({ claims: await listClaims(db, status(c), page(c)) }),
  );

  api.post("/claims/confirm", requireRole("analyst"), async (c) => {
    const body = idsSchema
      .extend({
        validFrom: z.string().optional(),
        validTo: z.string().optional(),
      })
      .safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    return c.json(
      await confirmClaims(
        db,
        c.get("user").email,
        body.data.ids,
        body.data.validFrom,
        body.data.validTo,
      ),
    );
  });

  api.post("/claims/reject", requireRole("analyst"), async (c) => {
    const body = idsSchema.safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    return c.json(await rejectClaims(db, c.get("user").email, body.data.ids));
  });

  api.get("/evidence", async (c) =>
    c.json({
      evidence: await listUnreviewedEvidence(
        db,
        c.req.query("domain") || undefined,
        page(c),
      ),
    }),
  );

  api.post("/evidence/validate", requireRole("analyst"), async (c) => {
    const body = idsSchema
      .extend({ confidence: z.string().min(1).optional() })
      .safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    return c.json(
      await validateEvidence(
        db,
        c.get("user").email,
        body.data.ids,
        body.data.confidence,
      ),
    );
  });

  api.post("/evidence/reject", requireRole("analyst"), async (c) => {
    const body = idsSchema.safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    return c.json(await rejectEvidence(db, c.get("user").email, body.data.ids));
  });

  api.get("/merges", async (c) => c.json({ pairs: await mergeCandidates(db) }));

  api.post("/merges", requireRole("supervisor"), async (c) => {
    const body = z
      .object({
        mergedId: z.number().int(),
        survivorId: z.number().int(),
      })
      .safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    await mergeNodes(
      db,
      c.get("user").email,
      body.data.mergedId,
      body.data.survivorId,
    );
    return c.json({ ok: true });
  });

  api.get("/documents", async (c) =>
    c.json({
      documents: await reviewDocuments(
        db,
        c.req.query("q"),
        c.req.query("pending") === "1",
        page(c),
      ),
    }),
  );

  api.delete("/documents/:id", requireRole("analyst"), async (c) => {
    const id = Number(c.req.param("id"));
    const evidence = await documentEvidenceCount(db, id);
    if (evidence > 0 && !hasRole(c.get("user"), "supervisor")) {
      return c.json({ error: "evidence_requires_supervisor", evidence }, 403);
    }
    await deleteDocument(db, c.get("user").email, id);
    return c.json({ ok: true });
  });

  api.post("/documents/closed", requireRole("analyst"), async (c) => {
    const domain = c.req.query("domain");
    if (!domain) return c.json({ error: "missing_domain" }, 400);
    const known = await db
      .select({ domain: domainNodeTypes.domain })
      .from(domainNodeTypes)
      .where(eq(domainNodeTypes.domain, domain))
      .limit(1)
      .get();
    if (!known) return c.json({ error: "unknown_domain" }, 422);
    const text = await c.req.text();
    return c.json(
      await uploadClosedDocuments(db, c.get("user").email, domain, text),
    );
  });

  api.onError((err, c) => {
    if (err instanceof RuleError) {
      return c.json({ error: err.code, message: err.message }, 422);
    }
    console.error(err);
    return c.json({ error: "internal" }, 500);
  });

  return api;
}
