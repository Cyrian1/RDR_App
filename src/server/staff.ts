import { randomBytes, randomUUID } from "node:crypto";
import QRCode from "qrcode";
import { CHECK_KEYS, type Check } from "../lib/texts";
import { signal, signalQueue, staffTarget } from "./bus";
import { releaseChats } from "./chats";
import { base32, checkTotp, hashPassword, hashToken, open, seal, subkey, verifyPassword } from "./crypto";
import { db, tx, type Db } from "./db";
import { env } from "./env";
import { AppError, unauthorized } from "./errors";
import { createSession, type Staff } from "./sessions";

export async function audit(c: Db, actor: string | null, action: string, target: string | null = null) {
  await c.query("INSERT INTO audit (actor_id, action, target_id) VALUES ($1, $2, $3)", [actor, action, target]);
}

const normEmail = (e: string) => e.trim().toLowerCase();

export async function apply(input: {
  email: string; password: string; fullName: string; displayName: string; structure: string; job: string;
}) {
  const hash = await hashPassword(input.password);
  // Une adresse déjà connue reçoit la même réponse : on ne révèle pas qui a un compte.
  await db().query(
    `INSERT INTO staff (id, role, status, email, password_hash, full_name, display_name, structure, job)
     VALUES ($1, 'specialist', 'pending', $2, $3, $4, $5, $6, $7) ON CONFLICT (email) DO NOTHING`,
    [randomUUID(), normEmail(input.email), hash, input.fullName, input.displayName, input.structure, input.job]);
  await signal(db(), "refresh", "s");
}

type LoginResult =
  | { step: "pending" | "refused" | "suspended" }
  | { step: "code"; token: string }
  | { step: "enroll"; token: string; secret: string; qr: string };

/** Premier facteur. Le jeton rendu ne donne accès à rien tant que le code n'est pas validé. */
export async function login(email: string, password: string): Promise<LoginResult> {
  const { rows } = await db().query("SELECT * FROM staff WHERE email = $1", [normEmail(email)]);
  const s = rows[0];
  if (!(await verifyPassword(password, s?.password_hash))) {
    if (s) await audit(db(), s.id, "login_failed");
    throw new AppError(401, "E-mail ou mot de passe incorrect.");
  }
  if (s.status !== "approved") return { step: s.status };
  const { token } = await createSession(db(), { kind: "staff", staffId: s.id });
  if (s.totp_confirmed_at) return { step: "code", token };

  const secret = randomBytes(20);
  await db().query("UPDATE staff SET totp_secret_enc = $2 WHERE id = $1 AND totp_confirmed_at IS NULL",
    [s.id, seal(subkey("totp"), secret, s.id)]);
  const issuer = encodeURIComponent(env.siteName);
  const uri = `otpauth://totp/${issuer}:${encodeURIComponent(s.email)}?secret=${base32(secret)}&issuer=${issuer}`;
  return { step: "enroll", token, secret: base32(secret), qr: await QRCode.toDataURL(uri, { margin: 1, width: 240 }) };
}

/** Second facteur, obligatoire. Rend un nouveau jeton, valable celui-là. */
export async function confirmCode(token: string | null, code: string): Promise<string> {
  if (!token) throw unauthorized();
  return tx(async (c) => {
    const { rows } = await c.query(
      `SELECT f.id, f.totp_secret_enc, f.totp_last_step FROM sessions s JOIN staff f ON f.id = s.staff_id
       WHERE s.token_hash = $1 AND NOT s.mfa AND s.expires_at > now() AND f.status = 'approved' FOR UPDATE OF f`,
      [hashToken(token)]);
    const s = rows[0];
    if (!s?.totp_secret_enc) throw unauthorized();
    const step = checkTotp(open(subkey("totp"), s.totp_secret_enc, s.id), code, Number(s.totp_last_step));
    if (step === null) throw new AppError(401, "Code incorrect. Attendez le suivant et réessayez.");
    await c.query(
      "UPDATE staff SET totp_last_step = $2, totp_confirmed_at = coalesce(totp_confirmed_at, now()), last_seen_at = now() WHERE id = $1",
      [s.id, step]);
    await c.query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
    await audit(c, s.id, "login");
    await signalQueue(c);
    return (await createSession(c, { kind: "staff", staffId: s.id, mfa: true })).token;
  });
}

export async function setAvailable(s: Staff, on: boolean) {
  await db().query("UPDATE staff SET available = $2 WHERE id = $1", [s.id, on]);
  await signalQueue(db());
}

export async function logout(s: Staff, token: string) {
  await releaseChats("staff_id = $1", [s.id]);
  await db().query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
  await db().query("UPDATE staff SET last_seen_at = NULL WHERE id = $1", [s.id]);
  await signalQueue(db());
}

/* ==================== Administrateur : comptes seulement, jamais les chats ==================== */

export async function listStaff() {
  const { rows } = await db().query(
    `SELECT s.id, s.status, s.email, s.full_name AS "fullName", s.display_name AS "displayName", s.structure, s.job,
       s.created_at AS "createdAt", s.checks, s.decision_note AS note, s.decided_at AS "decidedAt", d.full_name AS "decidedBy"
     FROM staff s LEFT JOIN staff d ON d.id = s.decided_by
     WHERE s.role = 'specialist' ORDER BY s.created_at`);
  return rows;
}

export type Decision =
  | { action: "approve"; checks: Check[] }
  | { action: "refuse" | "suspend" | "restore"; note: string };

const RULES = {
  approve: { from: "pending", to: "approved" },
  refuse: { from: "pending", to: "refused" },
  suspend: { from: "approved", to: "suspended" },
  restore: { from: "suspended", to: "approved" },
} as const;

export async function decide(admin: Staff, id: string, d: Decision) {
  if (d.action === "approve" && CHECK_KEYS.some((k) => !d.checks.includes(k))) {
    throw new AppError(400, "Faites tous les contrôles avant d’approuver.");
  }
  if (d.action !== "approve" && !d.note.trim()) throw new AppError(400, "Écrivez la raison.");
  const { from, to } = RULES[d.action];
  await tx(async (c) => {
    const { rowCount } = await c.query(
      `UPDATE staff SET status = $3, decided_at = now(), decided_by = $4,
         checks = coalesce($5, checks), decision_note = $6
       WHERE id = $1 AND status = $2 AND role = 'specialist'`,
      [id, from, to, admin.id, d.action === "approve" ? d.checks : null, d.action === "approve" ? null : d.note.trim()]);
    if (!rowCount) throw new AppError(409, "Ce dossier a déjà changé. Rechargez la page.");
    if (to === "suspended") await c.query("DELETE FROM sessions WHERE staff_id = $1", [id]);
    await audit(c, admin.id, d.action, id);
    await signal(c, "kick", staffTarget(id));
    await signal(c, "refresh", "s");
  });
  // Les droits sont déjà coupés ; les séances repartent dans la file.
  if (to === "suspended") await releaseChats("staff_id = $1", [id]);
}

/* ==================== Ligne de commande (scripts/staff.ts) ==================== */

export async function createAdmin(email: string, name: string, password: string) {
  await db().query(
    `INSERT INTO staff (id, role, status, email, password_hash, full_name, display_name, structure, job)
     VALUES ($1, 'admin', 'approved', $2, $3, $4, $4, '', 'Administration')`,
    [randomUUID(), normEmail(email), await hashPassword(password), name]);
}

/** Téléphone ou mot de passe perdu : nouveau mot de passe, second facteur à réinstaller. */
export async function resetAccess(email: string, password: string) {
  const { rows } = await db().query(
    `UPDATE staff SET password_hash = $2, totp_secret_enc = NULL, totp_confirmed_at = NULL, totp_last_step = 0
     WHERE email = $1 RETURNING id`, [normEmail(email), await hashPassword(password)]);
  if (!rows[0]) throw new Error("Aucun compte avec cette adresse");
  await db().query("DELETE FROM sessions WHERE staff_id = $1", [rows[0].id]);
  await releaseChats("staff_id = $1", [rows[0].id]);
  await audit(db(), null, "reset_access", rows[0].id);
}
