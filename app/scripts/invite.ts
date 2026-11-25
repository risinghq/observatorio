// Prints an invite link for one user of the cloud database, creating the user
// if needed. Opening the link makes a passkey on that device. This is how the first admin gets in; later admins invite
// from Gestión. Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
//
//   bun scripts/invite.ts ana@dominio.pe [admin|supervisor|analyst|reader]
import { INVITE_TTL, normalizeEmail } from "../src/accounts.ts";
import { USER_ROLES, type UserRole } from "../src/db/schema.ts";
import { newToken, tokenHash } from "../src/secrets.ts";

const SITE = "https://observatorio.rising.sh";

const [rawEmail, rawRole = "admin"] = process.argv.slice(2);
const email = normalizeEmail(rawEmail ?? "");
if (!/^[^@\s']+@[^@\s']+\.[^@\s']+$/.test(email)) {
  console.error("usage: bun scripts/invite.ts EMAIL [ROLE]");
  process.exit(2);
}
if (!USER_ROLES.includes(rawRole as UserRole)) {
  console.error(`role must be one of: ${USER_ROLES.join(", ")}`);
  process.exit(2);
}

const token = newToken();
const sql = [
  `INSERT INTO users (email, role) VALUES ('${email}', '${rawRole}') ON CONFLICT (email) DO NOTHING;`,
  `DELETE FROM invites WHERE email = '${email}';`,
  `INSERT INTO invites (token_hash, email, expires_at) VALUES ('${await tokenHash(token)}', '${email}', ${Date.now() + INVITE_TTL});`,
].join(" ");

const run = Bun.spawnSync(
  ["bunx", "wrangler", "d1", "execute", "DB", "--remote", "--command", sql],
  { stdout: "ignore", stderr: "inherit" },
);
if (run.exitCode !== 0) process.exit(run.exitCode ?? 1);

console.log(`${SITE}/#clave=${token}`);
