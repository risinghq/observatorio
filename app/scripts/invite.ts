// Prints an invite link for one user, creating the user if needed. Opening the
// link makes a passkey on that device. This is how the first admin gets in;
// later admins invite from Usuarios.
//
//   DB_PATH=accounts.db SITE_ORIGIN=https://observatorio.rising.sh \
//     bun scripts/invite.ts ana@dominio.pe [admin|supervisor|analyst|reader]
import {
  addUser,
  issueInvite,
  normalizeEmail,
  openAccounts,
  USER_ROLES,
  type UserRole,
} from "../src/accounts.ts";
import { resolveConfig } from "../src/config.ts";

const [rawEmail, role = "admin"] = process.argv.slice(2);
const email = normalizeEmail(rawEmail ?? "");
const { dbPath, siteOrigin } = resolveConfig(process.env);
if (
  !siteOrigin ||
  !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ||
  !USER_ROLES.includes(role as UserRole)
) {
  console.error(
    `usage: DB_PATH=FILE SITE_ORIGIN=URL bun scripts/invite.ts EMAIL [${USER_ROLES.join("|")}]`,
  );
  process.exit(2);
}

const db = openAccounts(dbPath);
addUser(db, { email, name: null, role: role as UserRole });
console.log(`${siteOrigin}/#clave=${issueInvite(db, email, Date.now())}`);
