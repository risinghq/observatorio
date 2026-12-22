import type { Database } from "bun:sqlite";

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
  USER_ROLES,
} from "./accounts.ts";
import { requireRole, SESSION_COOKIE, type AppEnv } from "./auth.ts";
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

function startSession(c: Context, db: Database, token: string) {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_TTL / 1000,
  });
  return c.json({ user: sessionUser(db, token, Date.now()) });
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
export function sessionRoutes(db: Database, origin: string): Hono {
  const r = new Hono();
  const rp = relyingParty(origin);

  r.post("/invite/check", async (c) => {
    const body = await parse(c, tokenSchema);
    const email = body && inviteEmail(db, body.token, Date.now());
    if (!email) return c.json({ error: "invalid_link" }, 404);
    return c.json({ email });
  });

  r.post("/invite/options", async (c) => {
    const body = await parse(c, tokenSchema);
    const email = body && inviteEmail(db, body.token, Date.now());
    if (!email) return c.json({ error: "invalid_link" }, 404);
    const options = await registrationOptions(rp, email);
    const challengeId = saveChallenge(db, options.challenge, Date.now());
    return c.json({ challengeId, options });
  });

  r.post("/invite/accept", async (c) => {
    const body = await parse(c, acceptSchema);
    if (!body) return c.json({ error: "invalid_body" }, 400);
    const challenge = takeChallenge(db, body.challengeId, Date.now());
    if (!challenge) return c.json({ error: "expired" }, 400);
    const credential = await verifyRegistration(
      rp,
      body.response as unknown as RegistrationResponseJSON,
      challenge,
    );
    if (!credential) return c.json({ error: "passkey_failed" }, 400);
    const token = acceptInvite(db, body.token, credential, Date.now());
    if (!token) return c.json({ error: "invalid_link" }, 404);
    return startSession(c, db, token);
  });

  r.post("/passkey/options", async (c) => {
    const options = await authenticationOptions(rp);
    const challengeId = saveChallenge(db, options.challenge, Date.now());
    return c.json({ challengeId, options });
  });

  r.post("/passkey", async (c) => {
    const body = await parse(c, signInSchema);
    if (!body) return c.json({ error: "invalid_body" }, 400);
    const challenge = takeChallenge(db, body.challengeId, Date.now());
    if (!challenge) return c.json({ error: "expired" }, 400);
    const stored = findPasskey(db, body.response.id);
    if (!stored) return c.json({ error: "unknown_passkey" }, 401);
    const counter = await verifyAuthentication(
      rp,
      body.response as unknown as AuthenticationResponseJSON,
      challenge,
      stored,
    );
    if (counter === null) return c.json({ error: "passkey_failed" }, 401);
    touchPasskey(db, stored.id, counter, Date.now());
    return startSession(c, db, createSession(db, stored.email, Date.now()));
  });

  r.delete("/session", (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) endSession(db, token);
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
export function userRoutes(db: Database, origin: string): Hono<AppEnv> {
  const r = new Hono<AppEnv>();
  r.use("/*", requireRole("admin"));

  const isSelf = (c: Context<AppEnv>) =>
    c.get("user").email === normalizeEmail(c.req.param("email") ?? "");
  // The token rides in the fragment, which the browser never sends to a
  // server, so it stays out of access logs and Referer headers.
  const inviteLink = (token: string) => `${origin}/#clave=${token}`;

  r.get("/", (c) => c.json({ users: listUsers(db, Date.now()) }));

  r.post("/", async (c) => {
    const body = await parse(c, newUserSchema);
    if (!body) return c.json({ error: "invalid_body" }, 400);
    const { email, role } = body;
    if (!addUser(db, { email, name: body.name || null, role }))
      return c.json({ error: "user_exists" }, 409);
    return c.json(
      { link: inviteLink(issueInvite(db, email, Date.now())!) },
      201,
    );
  });

  r.post("/:email/link", (c) => {
    const email = normalizeEmail(c.req.param("email"));
    const token = issueInvite(db, email, Date.now());
    if (!token) return c.json({ error: "not_found" }, 404);
    return c.json({ link: inviteLink(token) });
  });

  r.patch("/:email", async (c) => {
    if (isSelf(c)) return c.json({ error: "own_account" }, 409);
    const body = await parse(c, roleSchema);
    if (!body) return c.json({ error: "invalid_body" }, 400);
    if (!setRole(db, normalizeEmail(c.req.param("email")), body.role))
      return c.json({ error: "not_found" }, 404);
    return c.json({ ok: true });
  });

  r.delete("/:email/access", (c) => {
    if (isSelf(c)) return c.json({ error: "own_account" }, 409);
    removeAccess(db, normalizeEmail(c.req.param("email")));
    return c.json({ ok: true });
  });

  return r;
}
