import { describe, expect, test } from "bun:test";

import { createSession } from "../src/accounts.ts";
import { SESSION_COOKIE } from "../src/auth.ts";
import { users } from "../src/db/schema.ts";
import worker from "../src/worker.ts";
import { sqliteDb } from "./helpers.ts";

describe("worker fetch", () => {
  test("serves the API to a session and the web to anyone", async () => {
    const db = await sqliteDb();
    await db.insert(users).values({ email: "ana@x.pe", role: "reader" });
    const token = await createSession(db, "ana@x.pe", Date.now());
    const env = {
      DB: db.$client as unknown as D1Database,
      ASSETS: { fetch: () => new Response("static") } as unknown as Fetcher,
    };
    const get = (path: string, cookie = "") =>
      worker.fetch(
        new Request(`https://w${path}`, { headers: { cookie } }),
        env as never,
        {} as never,
      );

    expect((await get("/api/v1/catalogs")).status).toBe(401);
    const ok = await get("/api/v1/catalogs", `${SESSION_COOKIE}=${token}`);
    expect(ok.status).toBe(200);
    expect(await (await get("/")).text()).toBe("static");
  });
});
