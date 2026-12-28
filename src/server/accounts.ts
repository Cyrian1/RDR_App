import { randomUUID } from "node:crypto";
import { deleteHistory, visitorKeep } from "./chats";
import { hashPassword, hmac, open, seal, subkey, verifyPassword } from "./crypto";
import { db, tx } from "./db";
import { AppError } from "./errors";
import { createSession, type VisitorSession } from "./sessions";

const lookup = (pseudo: string) =>
  hmac(subkey("pseudo-lookup"), pseudo.normalize("NFKC").trim().toLocaleLowerCase("fr"));

/** Rattache un chat terminé au nouveau compte seulement si `keep` est demandé. */
export async function createAccount(session: VisitorSession | null, pseudo: string, password: string, keep: boolean) {
  if (session?.userId) throw new AppError(409, "Vous avez déjà un compte.");
  const id = randomUUID();
  const hash = await hashPassword(password);
  try {
    return await tx(async (c) => {
      await c.query("INSERT INTO users (id, pseudo_lookup, pseudo_enc, password_hash) VALUES ($1, $2, $3, $4)",
        [id, lookup(pseudo), seal(subkey("pseudo"), pseudo, id), hash]);
      if (keep && session) await visitorKeep(c, session.hash, id);
      return moveSession(c, session, id);
    });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new AppError(409, "Ce pseudo est déjà pris. Essayez-en un autre.");
    throw e;
  }
}

export async function login(session: VisitorSession | null, pseudo: string, password: string, keep: boolean) {
  const { rows } = await db().query("SELECT id, password_hash FROM users WHERE pseudo_lookup = $1", [lookup(pseudo)]);
  if (!(await verifyPassword(password, rows[0]?.password_hash))) throw new AppError(401, "Pseudo ou mot de passe incorrect.");
  return tx(async (c) => {
    await c.query("UPDATE users SET last_login_at = now() WHERE id = $1", [rows[0].id]);
    if (keep && session) await visitorKeep(c, session.hash, rows[0].id);
    return moveSession(c, session, rows[0].id);
  });
}

/** Nouveau jeton à chaque changement de droits (contre la fixation de session) ; le chat suit. */
async function moveSession(c: Parameters<typeof createSession>[0], old: VisitorSession | null, userId: string) {
  const s = await createSession(c, { kind: "visitor", userId });
  if (old) {
    await c.query("UPDATE chats SET session_hash = $2 WHERE session_hash = $1", [old.hash, s.hash]);
    await c.query("DELETE FROM sessions WHERE token_hash = $1", [old.hash]);
  }
  return s.token;
}

export async function profile(userId: string) {
  const { rows } = await db().query("SELECT pseudo_enc, keep_history FROM users WHERE id = $1", [userId]);
  return { pseudo: open(subkey("pseudo"), rows[0].pseudo_enc, userId).toString(), keepHistory: rows[0].keep_history as boolean };
}

export async function setKeepHistory(userId: string, on: boolean) {
  await db().query("UPDATE users SET keep_history = $2 WHERE id = $1", [userId, on]);
}

export async function deleteAccount(userId: string) {
  await deleteHistory(userId);
  await db().query("DELETE FROM users WHERE id = $1", [userId]);
}
