import { randomBytes, randomUUID } from "node:crypto";
import { signal } from "./bus";
import { chatForReport, type Message } from "./chats";
import { base32, createChatKey, destroyChatKeys, getChatKeys, hmac, open, seal, subkey } from "./crypto";
import { db, tx } from "./db";
import { AppError } from "./errors";
import type { Staff, VisitorSession } from "./sessions";
import { audit } from "./staff";

const lookup = (code: string) => hmac(subkey("report-code"), code.toUpperCase().replace(/[^A-Z0-9]/g, ""));

/** Rend le numéro de suivi, affiché une seule fois. L'échange n'est copié que si l'usager l'accepte. */
export async function createReport(session: VisitorSession, input: { reason: string; note: string; share: boolean }) {
  const chat = await chatForReport(session);
  const code = base32(randomBytes(10)).match(/.{4}/g)!.join("-");
  const id = randomUUID();
  const copyId = input.share ? randomUUID() : null;
  try {
    const key = await createChatKey(id);
    const copy = copyId && seal(await createChatKey(copyId), JSON.stringify(await chat.messages()), `report-copy:${id}`);
    await tx(async (c) => {
      await c.query(
        "INSERT INTO reports (id, code_lookup, reason, staff_id, note_enc, copy_id, copy_enc) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        [id, lookup(code), input.reason, chat.staffId, seal(key, input.note, `report-note:${id}`), copyId, copy]);
      await signal(c, "refresh", "s");
    });
  } catch (e) {
    await destroyChatKeys(copyId ? [id, copyId] : [id]);
    throw e;
  }
  return { code };
}

/** Suivi sans compte : le numéro suffit, et ne montre que l'état et la réponse. */
export async function followReport(code: string) {
  const { rows } = await db().query("SELECT id, reason, reply_enc, created_at FROM reports WHERE code_lookup = $1", [lookup(code)]);
  const r = rows[0];
  const key = r && (await getChatKeys([r.id])).get(r.id);
  if (!key) throw new AppError(404, "Aucun signalement avec ce numéro. Il s’efface 30 jours après la réponse.");
  return { reason: r.reason, date: r.created_at.toISOString(), reply: r.reply_enc && open(key, r.reply_enc, `report-reply:${r.id}`).toString() };
}

/* ---------- Administrateur ---------- */

export async function listReports() {
  const { rows } = await db().query(
    `SELECT r.*, s.full_name FROM reports r LEFT JOIN staff s ON s.id = r.staff_id
     ORDER BY r.closed_at DESC NULLS FIRST, r.created_at`);
  const keys = await getChatKeys(rows.map((r) => r.id));
  return rows.flatMap((r) => {
    const key = keys.get(r.id);
    if (!key) return [];
    return [{
      id: r.id, reason: r.reason, staffId: r.staff_id, staffName: r.full_name ?? "Compte supprimé",
      note: open(key, r.note_enc, `report-note:${r.id}`).toString(), hasCopy: r.copy_enc !== null,
      reply: r.reply_enc && open(key, r.reply_enc, `report-reply:${r.id}`).toString(),
      createdAt: r.created_at, closedAt: r.closed_at,
    }];
  });
}

/** Seul cas où un administrateur lit un échange : l'usager l'a joint, et chaque lecture est tracée. */
export async function readCopy(admin: Staff, id: string): Promise<Message[]> {
  const { rows } = await db().query("SELECT copy_id, copy_enc, staff_id FROM reports WHERE id = $1 AND copy_enc IS NOT NULL", [id]);
  const key = rows[0] && (await getChatKeys([rows[0].copy_id])).get(rows[0].copy_id);
  if (!key) throw new AppError(404, "L’échange n’est plus disponible.");
  await audit(db(), admin.id, "read_report_copy", rows[0].staff_id);
  return JSON.parse(open(key, rows[0].copy_enc, `report-copy:${id}`).toString());
}

/** La réponse clôt le signalement ; la copie de l'échange est détruite aussitôt. */
export async function replyReport(admin: Staff, id: string, reply: string) {
  const key = (await getChatKeys([id])).get(id);
  if (!key) throw new AppError(404, "Signalement introuvable.");
  await tx(async (c) => {
    const { rows } = await c.query(
      "UPDATE reports SET reply_enc = $2, closed_at = now() WHERE id = $1 AND closed_at IS NULL RETURNING staff_id",
      [id, seal(key, reply, `report-reply:${id}`)]);
    if (!rows[0]) throw new AppError(409, "Ce signalement a déjà reçu une réponse.");
    await audit(c, admin.id, "reply_report", rows[0].staff_id);
    await signal(c, "refresh", "s");
  });
  await destroyCopies("id = $1", [id]);
}

async function destroyCopies(where: string, params: unknown[] = []) {
  const { rows } = await db().query(`SELECT copy_id FROM reports WHERE copy_id IS NOT NULL AND ${where}`, params);
  const ids = rows.map((r) => r.copy_id);
  await destroyChatKeys(ids);
  if (ids.length) await db().query("UPDATE reports SET copy_id = NULL, copy_enc = NULL WHERE copy_id = ANY($1)", [ids]);
}

export async function purgeReports() {
  // Après une réponse, au cas où la destruction aurait échoué, et 90 jours au plus sans réponse.
  await destroyCopies("(closed_at IS NOT NULL OR created_at < now() - interval '90 days')");
  const { rows } = await db().query("SELECT id FROM reports WHERE closed_at < now() - interval '30 days'");
  const ids = rows.map((r) => r.id);
  await destroyChatKeys(ids);
  if (ids.length) await db().query("DELETE FROM reports WHERE id = ANY($1)", [ids]);
}
