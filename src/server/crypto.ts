import {
  createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync,
  randomBytes, scrypt, timingSafeEqual, type ScryptOptions,
} from "node:crypto";
import { keysDb } from "./db";
import { env } from "./env";

/* ---------- AES-256-GCM : nonce (12) | étiquette (16) | texte chiffré ---------- */

/** `context` est authentifié : un bloc déplacé vers une autre ligne ne se déchiffre plus. */
export function seal(key: Buffer, plain: string | Buffer, context: string): Buffer {
  const nonce = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, nonce).setAAD(Buffer.from(context));
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([nonce, c.getAuthTag(), body]);
}

export function open(key: Buffer, sealed: Buffer, context: string): Buffer {
  const d = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, 12), { authTagLength: 16 })
    .setAAD(Buffer.from(context));
  d.setAuthTag(sealed.subarray(12, 28));
  return Buffer.concat([d.update(sealed.subarray(28)), d.final()]);
}

/** Une sous-clé par usage, dérivée de la clé maître. */
export function subkey(purpose: "wrap" | "totp" | "pseudo" | "pseudo-lookup" | "report-code"): Buffer {
  return Buffer.from(hkdfSync("sha256", env.masterKey, "", `rdr/${purpose}`, 32));
}

/* ---------- Une clé par chat (et par signalement), dans une base séparée ---------- */

export async function createChatKey(chatId: string): Promise<Buffer> {
  const key = randomBytes(32);
  await keysDb().query("INSERT INTO chat_keys VALUES ($1, $2)", [chatId, seal(subkey("wrap"), key, chatId)]);
  return key;
}

export async function getChatKeys(chatIds: string[]): Promise<Map<string, Buffer>> {
  if (!chatIds.length) return new Map();
  const { rows } = await keysDb().query("SELECT * FROM chat_keys WHERE chat_id = ANY($1)", [chatIds]);
  const wrap = subkey("wrap");
  return new Map(rows.map((r) => [r.chat_id, open(wrap, r.wrapped_key, r.chat_id)]));
}

export async function destroyChatKeys(chatIds: string[]) {
  if (chatIds.length) await keysDb().query("DELETE FROM chat_keys WHERE chat_id = ANY($1)", [chatIds]);
}

/* ---------- Jetons et mots de passe ---------- */

export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest();
export const hmac = (key: Buffer, value: string) => createHmac("sha256", key).update(value).digest();

const SCRYPT = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const derive = (password: string, salt: Buffer, o: ScryptOptions) =>
  new Promise<Buffer>((ok, ko) =>
    scrypt(password.normalize("NFKC"), salt, 32, o, (e, k) => (e ? ko(e) : ok(k))));

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("base64")}.${(await derive(password, salt, SCRYPT)).toString("base64")}`;
}

const DUMMY = `${Buffer.alloc(16).toString("base64")}.${Buffer.alloc(32).toString("base64")}`;

/** Sans compte, le calcul a lieu quand même : la durée ne révèle pas si le compte existe. */
export async function verifyPassword(password: string, stored: string | undefined): Promise<boolean> {
  const [salt = "", hash = ""] = (stored ?? DUMMY).split(".");
  const got = await derive(password, Buffer.from(salt, "base64"), SCRYPT);
  return timingSafeEqual(got, Buffer.from(hash, "base64")) && stored !== undefined;
}

/* ---------- Code à usage unique (TOTP, RFC 6238 : SHA-1, 30 s, 6 chiffres) ---------- */

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32(buf: Buffer): string {
  const bits = [...buf].map((b) => b.toString(2).padStart(8, "0")).join("");
  return (bits.match(/.{1,5}/g) ?? []).map((c) => B32[parseInt(c.padEnd(5, "0"), 2)]).join("");
}

export function totp(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", secret).update(counter).digest();
  const at = h[19]! & 15;
  return String((h.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** Renvoie le pas de temps accepté (une période de tolérance de chaque côté), ou null. */
export function checkTotp(secret: Buffer, code: string, lastStep: number, now = Date.now()): number | null {
  const current = Math.floor(now / 30_000);
  for (const step of [current, current - 1, current + 1]) {
    if (step > lastStep && timingSafeEqual(Buffer.from(totp(secret, step)), Buffer.from(code))) return step;
  }
  return null;
}
