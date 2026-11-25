import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/server";
import type { Context } from "hono";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";

import {
  acceptInvite,
  addUser,
  createSession,
  endSession,
  findPasskey,
  inviteEmail,
  issueInvite,
  listUsers,
  normalizeEmail,
  removeAccess,
  saveChallenge,
  SESSION_TTL,
  sessionUser,
  setRole,
  takeChallenge,
  touchPasskey,
} from "./accounts.ts";
import { requireRole, SESSION_COOKIE, type AppEnv } from "./auth.ts";
import type { AppDatabase } from "./db/index.ts";
import { USER_ROLES } from "./db/schema.ts";
import {
  authenticationOptions,
  registrationOptions,
  relyingParty,
  verifyAuthentication,
  verifyRegistration,
} from "./passkeys.ts";

async function parse<T extends z.ZodType>(
  c: Context,
  schema: T,
): Promise<z.infer<T> | null> {
  const body = schema.safeParse(await c.req.json().catch(() => null));
  return body.success ? body.data : null;
}

async function startSession(c: Context, db: AppDatabase, token: string) {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_TTL / 1000,
  });
  return c.json({ user: await sessionUser(db, token, Date.now()) });
}

// The token rides in the fragment, which the browser never sends to a
// server, so it stays out of access logs and Referer headers.
function inviteLink(c: Context, token: string): string {
  return `${new URL(c.req.url).origin}/#clave=${token}`;
}

const tokenSchema = z.object({ token: z.string().min(1) });
// The WebAuthn library checks the response's shape; this only routes it.
const ceremony = {
  challengeId: z.string().min(1),
  response: z.looseObject({ id: z.string().min(1) }),
};
const acceptSchema = z.object({ token: z.string().min(1), ...ceremony });
const signInSchema = z.object(ceremony);

// Routes a visitor without a session needs: make a passkey from an invite
// link, sign in with a passkey, and sign out.
export function sessionRoutes(db: AppDatabase): Hono {
  const r = new Hono();

  r.post("/invite/check", async (c) => {
    const body = await parse(c, tokenSchema);
    const email = body ? await inviteEmail(db, body.token, Date.now()) : null;
    if (!email) return c.json({ error: "invalid_link" }, 404);
    return c.json({ email });
  });

  r.post("/invite/options", async (c) => {
    const body = await parse(c, tokenSchema);
    const email = body ? await inviteEmail(db, body.token, Date.now()) : null;
    if (!email) return c.json({ error: "invalid_link" }, 404);
    const options = await registrationOptions(relyingParty(c.req.url), email);
    const challengeId = await saveChallenge(db, options.challenge, Date.now());
    return c.json({ challengeId, options });
  });

  r.post("/invite/accept", async (c) => {
    const body = await parse(c, acceptSchema);
    if (!body) return c.json({ error: "invalid_body" }, 400);
    const challenge = await takeChallenge(db, body.challengeId, Date.now());
    if (!challenge) return c.json({ error: "expired" }, 400);
    const credential = await verifyRegistration(
      relyingParty(c.req.url),
      body.response as unknown as RegistrationResponseJSON,
      challenge,
    );
    if (!credential) return c.json({ error: "passkey_failed" }, 400);
    const token = await acceptInvite(db, body.token, credential, Date.now());
    if (!token) return c.json({ error: "invalid_link" }, 404);
    return startSession(c, db, token);
  });

  r.post("/passkey/options", async (c) => {
    const options = await authenticationOptions(relyingParty(c.req.url));
    const challengeId = await saveChallenge(db, options.challenge, Date.now());
    return c.json({ challengeId, options });
  });

  r.post("/passkey", async (c) => {
    const body = await parse(c, signInSchema);
    if (!body) return c.json({ error: "invalid_body" }, 400);
    const challenge = await takeChallenge(db, body.challengeId, Date.now());
    if (!challenge) return c.json({ error: "expired" }, 400);
    const stored = await findPasskey(db, body.response.id);
    if (!stored) return c.json({ error: "unknown_passkey" }, 401);
    const counter = await verifyAuthentication(
      relyingParty(c.req.url),
      body.response as unknown as AuthenticationResponseJSON,
      challenge,
      stored,
    );
    if (counter === null) return c.json({ error: "passkey_failed" }, 401);
    await touchPasskey(db, stored.id, counter, Date.now());
    const token = await createSession(db, stored.email, Date.now());
    return startSession(c, db, token);
  });

  r.delete("/session", async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) await endSession(db, token);
    deleteCookie(c, SESSION_COOKIE, { path: "/", secure: true });
    return c.json({ ok: true });
  });

  return r;
}

const newUserSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  name: z.string().trim().optional(),
  role: z.enum(USER_ROLES),
});
const roleSchema = z.object({ role: z.enum(USER_ROLES) });

// User administration. Mounted behind auth; every route needs an admin.
export function userRoutes(db: AppDatabase): Hono<AppEnv> {
  const r = new Hono<AppEnv>();
  r.use("/*", requireRole("admin"));

  const isSelf = (c: Context<AppEnv>) =>
    c.get("user").email === normalizeEmail(c.req.param("email") ?? "");

  r.get("/", async (c) => c.json({ users: await listUsers(db, Date.now()) }));

  r.post("/", async (c) => {
    const body = await parse(c, newUserSchema);
    if (!body) return c.json({ error: "invalid_body" }, 400);
    const email = body.email;
    const added = await addUser(db, {
      email,
      name: body.name || null,
      role: body.role,
    });
    if (!added) return c.json({ error: "user_exists" }, 409);
    const token = await issueInvite(db, email, Date.now());
    return c.json({ link: inviteLink(c, token!) }, 201);
  });

  r.post("/:email/link", async (c) => {
    const email = normalizeEmail(c.req.param("email"));
    const token = await issueInvite(db, email, Date.now());
    if (!token) return c.json({ error: "not_found" }, 404);
    return c.json({ link: inviteLink(c, token) });
  });

  r.patch("/:email", async (c) => {
    if (isSelf(c)) return c.json({ error: "own_account" }, 409);
    const body = await parse(c, roleSchema);
    if (!body) return c.json({ error: "invalid_body" }, 400);
    const email = normalizeEmail(c.req.param("email"));
    if (!(await setRole(db, email, body.role))) {
      return c.json({ error: "not_found" }, 404);
    }
    return c.json({ ok: true });
  });

  r.delete("/:email/access", async (c) => {
    if (isSelf(c)) return c.json({ error: "own_account" }, 409);
    await removeAccess(db, normalizeEmail(c.req.param("email")));
    return c.json({ ok: true });
  });

  return r;
}
