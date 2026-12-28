import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import {
  greeting, HANDOVER, MINOR_SUBJECT, STATES, urgentGreeting, type VisitorState,
} from "../lib/texts";
import { signal, signalQueue, staffTarget, visitorTarget } from "./bus";
import { createChatKey, destroyChatKeys, getChatKeys, open, seal } from "./crypto";
import { db, tx, type Db } from "./db";
import { AppError } from "./errors";
import { createSession, type Staff, type VisitorSession } from "./sessions";

/** Présent si le navigateur s'est signalé récemment (battement toutes les 30 s). */
export const PRESENT = "interval '75 seconds'";
/** Délai laissé à l'usager pour garder ou non un chat terminé, ou pour revenir après une coupure. */
export const GRACE = "interval '15 minutes'";

type Sender = "visitor" | "staff" | "system";
type Details = { pseudo: string; subject: string; state: VisitorState; staffName?: string };
type Row = {
  id: string; session_hash: Buffer | null; user_id: string | null; staff_id: string | null;
  status: "waiting" | "active" | "closed"; priority: number; minor: boolean; details_enc: Buffer;
  created_at: Date; closed_at: Date | null;
};
export type Message = { id: string; from: Sender; text: string };

const gone = () => new AppError(409, "Cette discussion est terminée.");
const sealDetails = (key: Buffer, id: string, d: Details) => seal(key, JSON.stringify(d), `details:${id}`);
const openDetails = (key: Buffer, r: Row): Details => JSON.parse(open(key, r.details_enc, `details:${r.id}`).toString());

async function append(c: PoolClient, chatId: string, key: Buffer, sender: Sender, text: string) {
  const id = randomUUID();
  await c.query(
    `INSERT INTO messages (id, chat_id, seq, sender, body_enc)
     SELECT $1, $2, coalesce(max(seq), 0) + 1, $3, $4 FROM messages WHERE chat_id = $2`,
    [id, chatId, sender, seal(key, text, `${chatId}:${id}:${sender}`)]);
}

async function readMessages(chatId: string, key: Buffer): Promise<Message[]> {
  const { rows } = await db().query("SELECT * FROM messages WHERE chat_id = $1 ORDER BY seq", [chatId]);
  return rows.map((m) => ({ id: m.id, from: m.sender, text: open(key, m.body_enc, `${chatId}:${m.id}:${m.sender}`).toString() }));
}

/** Verrouille la ligne : un message et une clôture simultanés passent l'un après l'autre. */
async function lock(c: PoolClient, where: string, params: unknown[]): Promise<Row | null> {
  return (await c.query(`SELECT * FROM chats WHERE ${where} FOR UPDATE`, params)).rows[0] ?? null;
}

async function keyOf(id: string): Promise<Buffer> {
  const key = (await getChatKeys([id])).get(id);
  if (!key) throw gone();
  return key;
}

/** La clé part en premier : si la suite échoue, le chat est déjà illisible et la purge repassera. */
export async function eraseChats(ids: string[]) {
  if (!ids.length) return;
  await destroyChatKeys(ids);
  const { rows } = await db().query("DELETE FROM chats WHERE id = ANY($1) RETURNING session_hash, staff_id, status", [ids]);
  for (const r of rows) {
    await signal(db(), "refresh", r.session_hash && visitorTarget(r.session_hash),
      r.status === "active" ? staffTarget(r.staff_id) : null);
  }
  if (rows.some((r) => r.status === "waiting")) await signalQueue(db());
}

/* ==================== Usager ==================== */

export async function startChat(
  session: VisitorSession | null,
  input: { pseudo: string; subject: string; state: VisitorState; firstWord?: string } | { pseudo: string; minor: true },
): Promise<string | null> {
  if (session) {
    const { rows } = await db().query("SELECT * FROM chats WHERE session_hash = $1", [session.hash]);
    const old: Row | undefined = rows[0];
    if (old && old.status !== "closed") throw new AppError(409, "Vous avez déjà une discussion ouverte.");
    if (old) await leaveClosed(session, old);
  }
  const minor = "minor" in input;
  const details: Details = minor
    ? { pseudo: input.pseudo, subject: MINOR_SUBJECT, state: "urgent" }
    : { pseudo: input.pseudo, subject: input.subject, state: input.state };
  const id = randomUUID();
  const key = await createChatKey(id);
  try {
    return await tx(async (c) => {
      const fresh = session ? null : await createSession(c, { kind: "visitor" });
      await c.query(
        "INSERT INTO chats (id, session_hash, status, priority, minor, details_enc) VALUES ($1, $2, 'waiting', $3, $4, $5)",
        [id, session?.hash ?? fresh!.hash, STATES[details.state].priority, minor, sealDetails(key, id, details)]);
      if (!minor && input.firstWord) await append(c, id, key, "visitor", input.firstWord);
      await signalQueue(c);
      return fresh?.token ?? null;
    });
  } catch (e) {
    await destroyChatKeys([id]);
    throw e;
  }
}

/** Un chat terminé puis quitté : gardé si l'usager l'a voulu, effacé sinon. */
async function leaveClosed(session: VisitorSession, chat: Row) {
  if (chat.user_id) await db().query("UPDATE chats SET session_hash = NULL WHERE id = $1 AND session_hash = $2", [chat.id, session.hash]);
  else await eraseChats([chat.id]);
}

export async function visitorChat(session: VisitorSession) {
  const { rows } = await db().query(
    `SELECT c.*, s.last_seen_at > now() - ${PRESENT} AS staff_present
     FROM chats c LEFT JOIN staff s ON s.id = c.staff_id WHERE c.session_hash = $1`, [session.hash]);
  const chat: (Row & { staff_present: boolean | null }) | undefined = rows[0];
  if (!chat) return null;
  const key = (await getChatKeys([chat.id])).get(chat.id);
  if (!key) return null;
  const d = openDetails(key, chat);
  const base = { status: chat.status, minor: chat.minor, urgent: chat.priority === 2, pseudo: d.pseudo, kept: chat.user_id !== null };
  if (chat.status !== "waiting") {
    return {
      ...base, ahead: 0, staffPresent: chat.staff_present === true,
      staffName: d.staffName ?? "", messages: await readMessages(chat.id, key),
    };
  }
  const ahead = await db().query(
    `SELECT count(*)::int AS n FROM chats WHERE status = 'waiting' AND id <> $1
     AND (priority > $2 OR (priority = $2 AND created_at < $3))`, [chat.id, chat.priority, chat.created_at]);
  return { ...base, ahead: ahead.rows[0].n as number, staffPresent: await someoneAvailable(), staffName: "", messages: [] };
}

async function someoneAvailable(): Promise<boolean> {
  const { rows } = await db().query(
    `SELECT 1 FROM staff WHERE role = 'specialist' AND status = 'approved' AND available
     AND last_seen_at > now() - ${PRESENT} LIMIT 1`);
  return rows.length > 0;
}

export const visitorSend = (s: VisitorSession, text: string) => send("session_hash = $1", s.hash, "visitor", text);
export const staffSend = (s: Staff, text: string) => send("staff_id = $1", s.id, "staff", text);

async function send(where: string, who: unknown, sender: Sender, text: string) {
  const { rows } = await db().query(`SELECT id FROM chats WHERE ${where} AND status = 'active'`, [who]);
  if (!rows[0]) throw gone();
  const key = await keyOf(rows[0].id);
  await tx(async (c) => {
    const chat = await lock(c, `id = $2 AND ${where} AND status = 'active'`, [who, rows[0].id]);
    if (!chat) throw gone();
    await append(c, chat.id, key, sender, text);
    await c.query("UPDATE chats SET last_activity_at = now() WHERE id = $1", [chat.id]);
    await signal(c, "refresh", visitorTarget(chat.session_hash!), staffTarget(chat.staff_id!));
  });
}

/**
 * Clôture. Le chat reste relisible quelques minutes par l'usager seul, le temps qu'il choisisse
 * de le garder ; avec l'historique activé il est gardé d'office. Celui d'un mineur est effacé aussitôt.
 */
async function close(c: PoolClient, chat: Row) {
  await c.query(
    `UPDATE chats SET status = 'closed', closed_at = now(), user_id = (
       SELECT u.id FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = chats.session_hash AND u.keep_history AND NOT chats.minor)
     WHERE id = $1`, [chat.id]);
  await signal(c, "refresh", chat.session_hash && visitorTarget(chat.session_hash), chat.staff_id && staffTarget(chat.staff_id));
}

/** « Terminer », ou annulation de la demande si personne n'a encore répondu. */
export async function visitorEnd(session: VisitorSession) {
  const chat = await tx(async (c) => {
    const row = await lock(c, "session_hash = $1", [session.hash]);
    if (row?.status === "active") await close(c, row);
    return row;
  });
  if (chat && (chat.status === "waiting" || chat.minor)) await eraseChats([chat.id]);
}

/** « Ne pas la garder » : efface tout de suite, même si l'historique est activé. */
export async function visitorDiscard(session: VisitorSession) {
  const { rows } = await db().query("SELECT id FROM chats WHERE session_hash = $1", [session.hash]);
  await eraseChats(rows.map((r) => r.id));
}

/** Quitte l'écran de fin sans changer le choix déjà fait. */
export async function visitorLeave(session: VisitorSession) {
  const { rows } = await db().query("SELECT * FROM chats WHERE session_hash = $1 AND status = 'closed'", [session.hash]);
  if (rows[0]) await leaveClosed(session, rows[0]);
}

export async function visitorKeep(c: Db, sessionHash: Buffer, userId: string) {
  const { rowCount } = await c.query(
    "UPDATE chats SET user_id = $2 WHERE session_hash = $1 AND status = 'closed' AND NOT minor", [sessionHash, userId]);
  return rowCount === 1;
}

/** Le chat qu'un usager peut signaler : en cours, ou terminé et pas encore effacé. */
export async function chatForReport(session: VisitorSession) {
  const { rows } = await db().query("SELECT id, staff_id FROM chats WHERE session_hash = $1 AND staff_id IS NOT NULL", [session.hash]);
  if (!rows[0]) throw new AppError(409, "Il n’y a plus de discussion à signaler.");
  return { staffId: rows[0].staff_id as string, messages: async () => readMessages(rows[0].id, await keyOf(rows[0].id)) };
}

/* ==================== Historique ==================== */

export async function listHistory(userId: string) {
  const { rows } = await db().query<Row>(
    "SELECT * FROM chats WHERE user_id = $1 AND status = 'closed' ORDER BY closed_at DESC", [userId]);
  const keys = await getChatKeys(rows.map((r) => r.id));
  return rows.flatMap((r) => {
    const key = keys.get(r.id);
    if (!key) return [];
    const d = openDetails(key, r);
    return [{ id: r.id, subject: d.subject, staffName: d.staffName ?? "", date: r.closed_at!.toISOString() }];
  });
}

export async function readHistory(userId: string, chatId: string): Promise<Message[]> {
  const { rows } = await db().query("SELECT id FROM chats WHERE id = $1 AND user_id = $2 AND status = 'closed'", [chatId, userId]);
  if (!rows[0]) throw new AppError(404, "Discussion introuvable.");
  return readMessages(chatId, await keyOf(chatId));
}

export async function deleteHistory(userId: string, chatId?: string) {
  const { rows } = await db().query(
    "SELECT id FROM chats WHERE user_id = $1 AND ($2::uuid IS NULL OR id = $2)", [userId, chatId ?? null]);
  await eraseChats(rows.map((r) => r.id));
}

/* ==================== Spécialiste ==================== */

type StaffRow = Row & { waited: number; present: boolean };
const STAFF_COLS = `*, floor(extract(epoch FROM now() - created_at) / 60)::int AS waited,
  visitor_seen_at > now() - ${PRESENT} AS present`;

function staffView(r: StaffRow, key: Buffer) {
  const d = openDetails(key, r);
  return { id: r.id, pseudo: d.pseudo, subject: d.subject, state: d.state, minor: r.minor, waited: r.waited, present: r.present };
}

/** Un spécialiste ne voit que la file et sa séance en cours. Tout s'arrête à la clôture. */
export async function staffState(s: Staff) {
  const { rows } = await db().query<StaffRow>(
    `SELECT ${STAFF_COLS} FROM chats WHERE status = 'waiting' OR (status = 'active' AND staff_id = $1)
     ORDER BY priority DESC, created_at`, [s.id]);
  const keys = await getChatKeys(rows.map((r) => r.id));
  const first = await db().query("SELECT * FROM messages WHERE chat_id = ANY($1) AND seq = 1 AND sender = 'visitor'", [rows.map((r) => r.id)]);
  const queue = [];
  let current = null;
  for (const r of rows) {
    const key = keys.get(r.id);
    if (!key) continue;
    if (r.status === "active") {
      current = { ...staffView(r, key), messages: await readMessages(r.id, key) };
    } else {
      const m = first.rows.find((x) => x.chat_id === r.id);
      queue.push({ ...staffView(r, key), firstWord: m ? open(key, m.body_enc, `${r.id}:${m.id}:visitor`).toString() : "" });
    }
  }
  return { me: { name: s.display_name, available: s.available }, queue, current };
}

export async function takeChat(s: Staff, chatId: string) {
  if (!s.available) throw new AppError(409, "Vous êtes en pause.");
  const key = await keyOf(chatId).catch(() => { throw new AppError(409, "Cette personne n’attend plus."); });
  try {
    await tx(async (c) => {
      const chat = await lock(c, "id = $1 AND status = 'waiting'", [chatId]);
      if (!chat) throw new AppError(409, "Cette personne n’attend plus.");
      const d = { ...openDetails(key, chat), staffName: s.display_name };
      await c.query(
        "UPDATE chats SET status = 'active', staff_id = $2, details_enc = $3, last_activity_at = now() WHERE id = $1",
        [chatId, s.id, sealDetails(key, chatId, d)]);
      await append(c, chatId, key, "staff", (chat.priority === 2 ? urgentGreeting : greeting)(s.display_name));
      await signalQueue(c);
    });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new AppError(409, "Terminez d’abord votre séance en cours.");
    throw e;
  }
}

/** L'usager a pu partir le premier : dans ce cas seule l'issue est comptée. */
export async function staffEnd(s: Staff, outcome: string) {
  const chat = await tx(async (c) => {
    const row = await lock(c, "staff_id = $1 AND status = 'active'", [s.id]);
    if (row) await close(c, row);
    await count(c, "outcome", outcome);
    return row;
  });
  if (chat?.minor) await eraseChats([chat.id]);
}

/** Rend une séance à la file : spécialiste suspendu, déconnecté ou absent. */
export async function releaseChats(where: string, params: unknown[]) {
  const { rows } = await db().query(`SELECT id FROM chats WHERE status = 'active' AND ${where}`, params);
  const keys = await getChatKeys(rows.map((r) => r.id));
  for (const [id, key] of keys) {
    await tx(async (c) => {
      const chat = await lock(c, "id = $1 AND status = 'active'", [id]);
      if (!chat) return;
      await append(c, id, key, "system", HANDOVER);
      await c.query("UPDATE chats SET status = 'waiting', staff_id = NULL WHERE id = $1", [id]);
      await signalQueue(c);
    });
  }
}

export async function count(c: Db, kind: "outcome" | "rating", value: string) {
  await c.query(
    `INSERT INTO stats VALUES (date_trunc('month', now()), $1, $2, 1)
     ON CONFLICT (month, kind, value) DO UPDATE SET count = stats.count + 1`, [kind, value]);
}

/** Destinataire d'un signal « écrit… ». */
export async function typingPeer(from: { session: Buffer } | { staffId: string }): Promise<string | null> {
  const { rows } = "session" in from
    ? await db().query("SELECT staff_id FROM chats WHERE session_hash = $1 AND status = 'active'", [from.session])
    : await db().query("SELECT session_hash FROM chats WHERE staff_id = $1 AND status = 'active'", [from.staffId]);
  if (!rows[0]) return null;
  return "session" in from ? staffTarget(rows[0].staff_id) : visitorTarget(rows[0].session_hash);
}
