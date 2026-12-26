import type { Database } from "bun:sqlite";

import { Hono, type Context } from "hono";
import { z } from "zod";

import type { AppEnv } from "./auth.ts";
import {
  follow,
  followedQuery,
  follows,
  markSeen,
  picks,
  savePicks,
  seenUntil,
  unfollow,
} from "./desk.ts";
import { currentAct } from "./news/cases.ts";
import { readUntil, whatsNew } from "./news/whats-new.ts";

/** How far back the first visit looks. */
const FIRST_LOOK = 7 * 86_400_000;
const MOST_PICKS = 100;

const querySchema = z.object({ query: z.record(z.string(), z.string()) });
const picksSchema = z.object({
  picks: z.array(z.number().int().positive()).max(MOST_PICKS),
});
const seenSchema = z.object({ until: z.iso.datetime() });

/** What the user follows, has seen and chose for a brief. */
export function deskRoutes(accounts: Database, news: Database): Hono<AppEnv> {
  const api = new Hono<AppEnv>();
  const body = async <T extends z.ZodType>(c: Context, schema: T) => {
    const read = schema.safeParse(await c.req.json().catch(() => null));
    return read.success ? read.data : null;
  };
  const desk = (email: string) => ({
    follows: follows(accounts, email),
    picks: [
      ...new Set(picks(accounts, email).map((id) => currentAct(news, id))),
    ],
  });

  api.get("/desk", (c) => c.json(desk(c.get("user").email)));

  api.post("/desk/follow", async (c) => {
    const { email } = c.get("user");
    const query = followedQuery((await body(c, querySchema))?.query ?? {});
    if (!query) return c.json({ error: "invalid_body" }, 400);
    follow(accounts, email, query);
    return c.json(desk(email));
  });

  api.post("/desk/unfollow", async (c) => {
    const { email } = c.get("user");
    const query = followedQuery((await body(c, querySchema))?.query ?? {});
    unfollow(accounts, email, query);
    return c.json(desk(email));
  });

  api.put("/desk/picks", async (c) => {
    const { email } = c.get("user");
    const read = await body(c, picksSchema);
    if (!read) return c.json({ error: "invalid_body" }, 400);
    savePicks(accounts, email, read.picks);
    return c.json(desk(email));
  });

  // After what the user follows comes the rest of the area on screen, which is
  // the whole country when no place is named.
  api.get("/desk/new", (c) => {
    const { email } = c.get("user");
    const area = followedQuery({ place: c.req.query("place") ?? "" });
    const searches = [...new Set([...follows(accounts, email), area])];
    const since =
      seenUntil(accounts, email) ??
      new Date(Date.now() - FIRST_LOOK).toISOString();
    return c.json({
      since,
      until: readUntil(news),
      searches: whatsNew(news, searches, since),
    });
  });

  api.post("/desk/seen", async (c) => {
    const read = await body(c, seenSchema);
    if (!read) return c.json({ error: "invalid_body" }, 400);
    markSeen(accounts, c.get("user").email, read.until);
    return c.json({ ok: true });
  });

  return api;
}
