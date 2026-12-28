import { deleteAccount } from "./accounts";
import { eraseChats, GRACE, releaseChats } from "./chats";
import { db } from "./db";
import { purgeReports } from "./reports";

/** Durées de conservation. Lancé chaque minute ; sans danger si plusieurs serveurs le lancent. */
export async function purge() {
  // Séance coupée, chez un usager qui a activé l'historique : elle est rangée, pas effacée.
  await db().query(
    `UPDATE chats SET status = 'closed', closed_at = now(), user_id = s.user_id
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = chats.session_hash AND u.keep_history AND NOT chats.minor
       AND chats.status = 'active' AND chats.last_activity_at < now() - interval '1 hour'`);
  const { rows } = await db().query(
    `SELECT id FROM chats WHERE user_id IS NULL AND (
       (status = 'active' AND last_activity_at < now() - interval '1 hour')
       OR (status = 'waiting' AND visitor_seen_at < now() - ${GRACE})
       OR (status = 'closed' AND closed_at < now() - ${GRACE}))`);
  await eraseChats(rows.map((r) => r.id));

  // Le spécialiste a disparu : l'usager ne doit pas rester seul.
  await releaseChats("staff_id IN (SELECT id FROM staff WHERE last_seen_at IS NULL OR last_seen_at < now() - interval '5 minutes')", []);

  await purgeReports();

  const idle = await db().query("SELECT id FROM users WHERE last_login_at < now() - interval '12 months'");
  for (const u of idle.rows) await deleteAccount(u.id);

  await db().query("DELETE FROM sessions WHERE expires_at < now()");
  await db().query("DELETE FROM audit WHERE at < now() - interval '12 months'");
}
