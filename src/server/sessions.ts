import type { Db } from "./db";
import { db } from "./db";
import { hashToken, newToken } from "./crypto";
import { env } from "./env";
import { AppError, unauthorized } from "./errors";

export type Kind = "visitor" | "staff";
export type VisitorSession = { hash: Buffer; userId: string | null };
export type Staff = {
  id: string; role: "specialist" | "admin"; display_name: string; full_name: string; available: boolean;
};

const HOURS = 12;

export function cookieName(kind: Kind) {
  const name = kind === "visitor" ? "a" : "b"; // noms neutres
  return env.secureCookies ? `__Host-${name}` : name;
}

/** Cookie de session : ni Expires ni Max-Age, il disparaît avec le navigateur. */
export function cookieHeader(kind: Kind, token: string | null) {
  return `${cookieName(kind)}=${token ?? ""}; Path=/; HttpOnly; SameSite=Strict`
    + (env.secureCookies ? "; Secure" : "") + (token === null ? "; Max-Age=0" : "");
}

export function readCookie(header: string | null | undefined, kind: Kind): string | null {
  const prefix = `${cookieName(kind)}=`;
  const part = header?.split(";").map((p) => p.trim()).find((p) => p.startsWith(prefix));
  return part?.slice(prefix.length) || null;
}

export async function createSession(
  c: Db, s: { kind: Kind; userId?: string; staffId?: string; mfa?: boolean },
): Promise<{ token: string; hash: Buffer }> {
  const token = newToken();
  const hash = hashToken(token);
  await c.query(
    `INSERT INTO sessions (token_hash, kind, user_id, staff_id, mfa, expires_at)
     VALUES ($1, $2, $3, $4, $5, now() + make_interval(hours => $6))`,
    [hash, s.kind, s.userId ?? null, s.staffId ?? null, s.mfa ?? false, HOURS]);
  return { token, hash };
}

export async function visitorSession(token: string | null): Promise<VisitorSession | null> {
  if (!token) return null;
  const { rows } = await db().query(
    "SELECT user_id FROM sessions WHERE token_hash = $1 AND kind = 'visitor' AND expires_at > now()", [hashToken(token)]);
  return rows[0] ? { hash: hashToken(token), userId: rows[0].user_id } : null;
}

/** Seul un compte approuvé, avec le second facteur validé, passe. Vérifié à chaque requête. */
export async function staffSession(token: string | null): Promise<Staff | null> {
  if (!token) return null;
  const { rows } = await db().query(
    `SELECT f.id, f.role, f.display_name, f.full_name, f.available
     FROM sessions s JOIN staff f ON f.id = s.staff_id
     WHERE s.token_hash = $1 AND s.kind = 'staff' AND s.mfa AND s.expires_at > now() AND f.status = 'approved'`,
    [hashToken(token)]);
  return rows[0] ?? null;
}

export async function requireStaff(token: string | null, role: Staff["role"]): Promise<Staff> {
  const s = await staffSession(token);
  if (!s) throw unauthorized();
  if (s.role !== role) throw new AppError(403, "Cette page n’est pas accessible avec votre compte.");
  return s;
}

export async function deleteSession(c: Db, token: string) {
  await c.query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
}
