import { describe, expect, test } from "bun:test";

import { generateKeyPair, exportJWK, SignJWT } from "jose";

import { users } from "../src/db/schema.ts";
import worker from "../src/worker.ts";
import { sqliteDb } from "./helpers.ts";

describe("worker fetch", () => {
  test("fetches the Access certs once across requests", async () => {
    const db = await sqliteDb();
    await db
      .insert(users)
      .values({ email: "ana@x.pe", role: "reader" })
      .onConflictDoNothing();

    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const jwk = await exportJWK(publicKey);
    jwk.kid = "test-key";
    jwk.alg = "RS256";

    const certsUrl = "https://team.cloudflareaccess.com/cdn-cgi/access/certs";
    let fetches = 0;
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = String(input.url ?? input);
      if (url === certsUrl) {
        fetches++;
        return new Response(JSON.stringify({ keys: [jwk] }), {
          headers: { "content-type": "application/json" },
        });
      }
      return realFetch(input, init);
    }) as typeof fetch;

    const jwt = await new SignJWT({ email: "ana@x.pe" })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setIssuer("https://team.cloudflareaccess.com")
      .setAudience("test-aud")
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(privateKey);

    const env = {
      DB: db.$client as unknown as D1Database,
      ASSETS: { fetch: () => new Response("static") } as unknown as Fetcher,
      CF_TEAM_DOMAIN: "team",
      CF_ACCESS_AUD: "test-aud",
    };
    const req = () =>
      new Request("https://w/api/v1/catalogs", {
        headers: {
          "Cf-Access-Jwt-Assertion": jwt,
          "Cf-Access-Authenticated-User-Email": "ana@x.pe",
        },
      });
    try {
      const r1 = await worker.fetch(req(), env as never, {} as never);
      const r2 = await worker.fetch(req(), env as never, {} as never);
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(fetches).toBe(1);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
