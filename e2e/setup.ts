import { closeDb, db, keysDb, migrate } from "../src/server/db";
import { createAdmin } from "../src/server/staff";

export default async function setup() {
  await migrate();
  await db().query("TRUNCATE users, staff, sessions, chats, messages, stats, audit, reports CASCADE");
  await keysDb().query("TRUNCATE chat_keys");
  for (const p of ["pc", "mobile"]) await createAdmin(`admin-${p}@exemple.fr`, "Admin Exemple", "mot-de-passe-admin");
  await closeDb();
}
