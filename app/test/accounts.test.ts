import { describe, expect, test } from "bun:test";

import {
  addUser,
  createSession,
  issueInvite,
  login,
  LOCK_TIME,
  MAX_FAILED_LOGINS,
  SESSION_TTL,
  sessionUser,
} from "../src/accounts.ts";
import { createApp } from "../src/api.ts";
import { SESSION_COOKIE } from "../src/auth.ts";
import type { AppDatabase } from "../src/db/index.ts";
import { hashPassword, verifyPassword } from "../src/secrets.ts";
import { d1Db, sqliteDb, testConfig } from "./helpers.ts";

const PASSWORD = "una clave larga";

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
        new Request(`https://obs.test/api/v1${path}`, {
          method,
          headers: { "content-type": "application/json", cookie },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
      );
      return { res, body: (await res.json()) as any };
    };

    // An admin with a password and a live session, as the bootstrap script
    // leaves the first admin.
    const setup = async () => {
      db = await makeDb();
      app = createApp(db, testConfig({ mode: "cloud" }));
      await addUser(db, { email: "jefa@x.pe", name: "Jefa", role: "admin" });
      const token = await issueInvite(db, "jefa@x.pe", Date.now());
      const { res } = await call("POST", "/auth/invite/accept", {
        token,
        password: PASSWORD,
      });
      return cookieFrom(res);
    };

    test("the cloud refuses a request without a session", async () => {
      await setup();
      const { res } = await call("GET", "/catalogs");
      expect(res.status).toBe(401);
    });

    test("an invite becomes a password and a session", async () => {
      const admin = await setup();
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

      const weak = await call("POST", "/auth/invite/accept", {
        token,
        password: "corta",
      });
      expect(weak.res.status).toBe(400);

      const accepted = await call("POST", "/auth/invite/accept", {
        token,
        password: PASSWORD,
      });
      expect(accepted.res.status).toBe(200);
      const header = accepted.res.headers.get("set-cookie") ?? "";
      expect(header).toContain("HttpOnly");
      expect(header).toContain("Secure");
      expect(header).toContain("SameSite=Lax");

      const me = await call("GET", "/me", undefined, cookieFrom(accepted.res));
      expect(me.body.user).toEqual({ email: "ana@x.pe", role: "analyst" });

      const reused = await call("POST", "/auth/invite/accept", {
        token,
        password: PASSWORD,
      });
      expect(reused.res.status).toBe(404);
    });

    test("login, logout and a wrong password", async () => {
      await setup();
      const wrong = await call("POST", "/auth/session", {
        email: "jefa@x.pe",
        password: "otra clave cualquiera",
      });
      expect(wrong.res.status).toBe(401);
      const unknown = await call("POST", "/auth/session", {
        email: "nadie@x.pe",
        password: PASSWORD,
      });
      expect(unknown.res.status).toBe(401);

      const ok = await call("POST", "/auth/session", {
        email: "JEFA@x.pe",
        password: PASSWORD,
      });
      expect(ok.res.status).toBe(200);
      const cookie = cookieFrom(ok.res);
      expect((await call("GET", "/me", undefined, cookie)).res.status).toBe(
        200,
      );

      await call("DELETE", "/auth/session", undefined, cookie);
      expect((await call("GET", "/me", undefined, cookie)).res.status).toBe(
        401,
      );
    });

    test("a new link resets the password and ends old sessions", async () => {
      const admin = await setup();
      await call(
        "POST",
        "/users",
        { email: "ana@x.pe", role: "reader" },
        admin,
      );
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

      const accepted = await call("POST", "/auth/invite/accept", {
        token: tokenFrom(second.body.link),
        password: PASSWORD,
      });
      const oldSession = cookieFrom(accepted.res);
      const third = await call(
        "POST",
        "/users/ana@x.pe/link",
        undefined,
        admin,
      );
      await call("POST", "/auth/invite/accept", {
        token: tokenFrom(third.body.link),
        password: "la clave nueva de ana",
      });
      expect((await call("GET", "/me", undefined, oldSession)).res.status).toBe(
        401,
      );
    });

    test("only an admin manages users, and never their own account", async () => {
      const admin = await setup();
      const created = await call(
        "POST",
        "/users",
        { email: "ana@x.pe", role: "reader" },
        admin,
      );
      const accepted = await call("POST", "/auth/invite/accept", {
        token: tokenFrom(created.body.link),
        password: PASSWORD,
      });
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
      ]);

      await call("DELETE", "/users/ana@x.pe/access", undefined, admin);
      expect((await call("GET", "/me", undefined, reader)).res.status).toBe(
        401,
      );
      const after = await call("GET", "/users", undefined, admin);
      expect(after.body.users[0].status).toBe("none");
    });

    test("ten wrong passwords lock the account for a while", async () => {
      await setup();
      const now = Date.now();
      for (let i = 0; i < MAX_FAILED_LOGINS - 1; i++) {
        const r = await login(db, "jefa@x.pe", "mala", now);
        expect(r).toEqual({ ok: false, error: "invalid_login" });
      }
      expect(await login(db, "jefa@x.pe", "mala", now)).toEqual({
        ok: false,
        error: "locked",
      });
      expect(await login(db, "jefa@x.pe", PASSWORD, now)).toEqual({
        ok: false,
        error: "locked",
      });
      const later = await login(db, "jefa@x.pe", PASSWORD, now + LOCK_TIME);
      expect(later.ok).toBe(true);
    });

    test("a session expires", async () => {
      await setup();
      const now = Date.now();
      const token = await createSession(db, "jefa@x.pe", now);
      expect(
        await sessionUser(db, token, now + SESSION_TTL - 1),
      ).not.toBeNull();
      expect(await sessionUser(db, token, now + SESSION_TTL)).toBeNull();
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

test("a password hash verifies only its own password", async () => {
  const stored = await hashPassword(PASSWORD);
  expect(stored.startsWith("pbkdf2-sha256$100000$")).toBe(true);
  expect(await verifyPassword(PASSWORD, stored)).toBe(true);
  expect(await verifyPassword("otra", stored)).toBe(false);
  expect(await verifyPassword(PASSWORD, "basura")).toBe(false);
});
