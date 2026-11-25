import { describe, expect, test } from "bun:test";

import {
  addUser,
  CHALLENGE_TTL,
  createSession,
  issueInvite,
  saveChallenge,
  SESSION_TTL,
  sessionUser,
  takeChallenge,
} from "../src/accounts.ts";
import { createApp } from "../src/api.ts";
import { SESSION_COOKIE } from "../src/auth.ts";
import type { AppDatabase } from "../src/db/index.ts";
import { softPasskey } from "./authenticator.ts";
import { d1Db, sqliteDb, testConfig } from "./helpers.ts";

const ORIGIN = "https://obs.test";

type Passkey = Awaited<ReturnType<typeof softPasskey>>;

function cookieFrom(res: Response): string {
  const header = res.headers.get("set-cookie") ?? "";
  const match = header.match(new RegExp(`${SESSION_COOKIE}=([^;]*)`));
  return match ? `${SESSION_COOKIE}=${match[1]}` : "";
}

function tokenFrom(link: string): string {
  return new URL(link).hash.replace("#clave=", "");
}

function accountSuite(label: string, makeDb: () => Promise<AppDatabase>) {
  describe(`accounts over ${label}`, () => {
    let db: AppDatabase;
    let app: ReturnType<typeof createApp>;

    const call = async (
      method: string,
      path: string,
      body?: unknown,
      cookie = "",
    ) => {
      const res = await app.fetch(
        new Request(`${ORIGIN}/api/v1${path}`, {
          method,
          headers: { "content-type": "application/json", cookie },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
      );
      return { res, body: (await res.json()) as any };
    };

    // The two calls the browser makes for an invite link: ask for options,
    // then send the new passkey back.
    const register = async (token: string, key: Passkey) => {
      const start = await call("POST", "/auth/invite/options", { token });
      if (start.res.status !== 200) return start;
      return call("POST", "/auth/invite/accept", {
        token,
        challengeId: start.body.challengeId,
        response: await key.create(start.body.options.challenge),
      });
    };

    const signIn = async (key: Passkey) => {
      const start = await call("POST", "/auth/passkey/options");
      return call("POST", "/auth/passkey", {
        challengeId: start.body.challengeId,
        response: await key.get(start.body.options.challenge),
      });
    };

    // An admin with a passkey and a live session, as the bootstrap script
    // and its link leave the first admin.
    const setup = async () => {
      db = await makeDb();
      app = createApp(db, testConfig({ mode: "cloud" }));
      await addUser(db, { email: "jefa@x.pe", name: "Jefa", role: "admin" });
      const token = await issueInvite(db, "jefa@x.pe", Date.now());
      const key = await softPasskey(ORIGIN);
      const { res } = await register(token!, key);
      return { admin: cookieFrom(res), key };
    };

    const invite = async (admin: string, email: string, role = "reader") => {
      const created = await call("POST", "/users", { email, role }, admin);
      return tokenFrom(created.body.link);
    };

    test("the cloud refuses a request without a session", async () => {
      await setup();
      const { res } = await call("GET", "/catalogs");
      expect(res.status).toBe(401);
    });

    test("an invite link becomes a passkey and a session, once", async () => {
      const { admin } = await setup();
      const created = await call(
        "POST",
        "/users",
        { email: " Ana@X.pe ", name: "Ana", role: "analyst" },
        admin,
      );
      expect(created.res.status).toBe(201);
      const token = tokenFrom(created.body.link);

      const check = await call("POST", "/auth/invite/check", { token });
      expect(check.body.email).toBe("ana@x.pe");

      const options = await call("POST", "/auth/invite/options", { token });
      expect(options.body.options.rp.id).toBe("obs.test");
      expect(options.body.options.user.name).toBe("ana@x.pe");
      expect(options.body.options.authenticatorSelection.residentKey).toBe(
        "required",
      );

      const accepted = await register(token, await softPasskey(ORIGIN));
      expect(accepted.res.status).toBe(200);
      const header = accepted.res.headers.get("set-cookie") ?? "";
      expect(header).toContain("HttpOnly");
      expect(header).toContain("Secure");
      expect(header).toContain("SameSite=Lax");

      const me = await call("GET", "/me", undefined, cookieFrom(accepted.res));
      expect(me.body.user).toEqual({ email: "ana@x.pe", role: "analyst" });

      // Options fetched before the link was spent cannot spend it again.
      const late = await call("POST", "/auth/invite/accept", {
        token,
        challengeId: options.body.challengeId,
        response: await (
          await softPasskey(ORIGIN)
        ).create(options.body.options.challenge),
      });
      expect(late.res.status).toBe(404);
      expect(late.body.error).toBe("invalid_link");
      const reused = await register(token, await softPasskey(ORIGIN));
      expect(reused.res.status).toBe(404);
    });

    test("a passkey made for another site does not spend the link", async () => {
      const { admin } = await setup();
      const token = await invite(admin, "ana@x.pe");
      const wrong = await register(
        token,
        await softPasskey("https://otro.test"),
      );
      expect(wrong.res.status).toBe(400);
      expect(wrong.body.error).toBe("passkey_failed");
      const right = await register(token, await softPasskey(ORIGIN));
      expect(right.res.status).toBe(200);
    });

    test("sign in with the passkey, sign out", async () => {
      const { key } = await setup();
      const ok = await signIn(key);
      expect(ok.res.status).toBe(200);
      expect(ok.body.user).toEqual({ email: "jefa@x.pe", role: "admin" });
      const cookie = cookieFrom(ok.res);
      expect((await call("GET", "/me", undefined, cookie)).res.status).toBe(
        200,
      );

      await call("DELETE", "/auth/session", undefined, cookie);
      expect((await call("GET", "/me", undefined, cookie)).res.status).toBe(
        401,
      );
    });

    test("an unknown passkey or a reused challenge is refused", async () => {
      const { key } = await setup();
      const stranger = await signIn(await softPasskey(ORIGIN));
      expect(stranger.res.status).toBe(401);
      expect(stranger.body.error).toBe("unknown_passkey");

      const start = await call("POST", "/auth/passkey/options");
      const response = await key.get(start.body.options.challenge);
      const body = { challengeId: start.body.challengeId, response };
      expect((await call("POST", "/auth/passkey", body)).res.status).toBe(200);
      const replay = await call("POST", "/auth/passkey", body);
      expect(replay.res.status).toBe(400);
      expect(replay.body.error).toBe("expired");
    });

    test("a new link adds a passkey on another device", async () => {
      const { admin } = await setup();
      const phone = await softPasskey(ORIGIN);
      const laptop = await softPasskey(ORIGIN);
      await register(await invite(admin, "ana@x.pe"), phone);

      const first = await call(
        "POST",
        "/users/ana@x.pe/link",
        undefined,
        admin,
      );
      const second = await call(
        "POST",
        "/users/ana@x.pe/link",
        undefined,
        admin,
      );
      const stale = await call("POST", "/auth/invite/check", {
        token: tokenFrom(first.body.link),
      });
      expect(stale.res.status).toBe(404);

      await register(tokenFrom(second.body.link), laptop);
      expect((await signIn(phone)).res.status).toBe(200);
      expect((await signIn(laptop)).res.status).toBe(200);
    });

    test("only an admin manages users, and never their own account", async () => {
      const { admin } = await setup();
      const ana = await softPasskey(ORIGIN);
      const accepted = await register(await invite(admin, "ana@x.pe"), ana);
      const reader = cookieFrom(accepted.res);
      expect((await call("GET", "/users", undefined, reader)).res.status).toBe(
        403,
      );

      const dup = await call(
        "POST",
        "/users",
        { email: "ana@x.pe", role: "reader" },
        admin,
      );
      expect(dup.res.status).toBe(409);
      await invite(admin, "luis@x.pe");

      const self = await call(
        "PATCH",
        "/users/jefa@x.pe",
        { role: "reader" },
        admin,
      );
      expect(self.res.status).toBe(409);

      await call("PATCH", "/users/ana@x.pe", { role: "supervisor" }, admin);
      const list = await call("GET", "/users", undefined, admin);
      expect(list.body.users).toEqual([
        { email: "ana@x.pe", name: null, role: "supervisor", status: "active" },
        { email: "jefa@x.pe", name: "Jefa", role: "admin", status: "active" },
        { email: "luis@x.pe", name: null, role: "reader", status: "invited" },
      ]);

      await call("DELETE", "/users/ana@x.pe/access", undefined, admin);
      expect((await call("GET", "/me", undefined, reader)).res.status).toBe(
        401,
      );
      expect((await signIn(ana)).body.error).toBe("unknown_passkey");
      const after = await call("GET", "/users", undefined, admin);
      expect(after.body.users[0].status).toBe("none");
    });

    test("a session and a challenge expire", async () => {
      await setup();
      const now = Date.now();
      const token = await createSession(db, "jefa@x.pe", now);
      expect(
        await sessionUser(db, token, now + SESSION_TTL - 1),
      ).not.toBeNull();
      expect(await sessionUser(db, token, now + SESSION_TTL)).toBeNull();

      const id = await saveChallenge(db, "reto", now);
      expect(await takeChallenge(db, id, now + CHALLENGE_TTL)).toBeNull();
    });

    test("local mode needs no login", async () => {
      db = await makeDb();
      const config = testConfig();
      const { ensureLocalAdmin } = await import("../src/auth.ts");
      await ensureLocalAdmin(db, config);
      app = createApp(db, config);
      const me = await call("GET", "/me");
      expect(me.body).toEqual({
        user: { email: config.localAdminEmail, role: "admin" },
        mode: "local",
      });
    });
  });
}

accountSuite("bun:sqlite", sqliteDb);
accountSuite("D1", d1Db);
