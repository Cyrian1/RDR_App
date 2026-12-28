import { handle } from "../src/server/api";
import { totp } from "../src/server/crypto";
import { db, keysDb, migrate } from "../src/server/db";
import { createAdmin } from "../src/server/staff";
import { CHECK_KEYS } from "../src/lib/texts";

export async function reset() {
  await migrate();
  await db().query("TRUNCATE users, staff, sessions, chats, messages, stats, audit, reports CASCADE");
  await keysDb().query("TRUNCATE chat_keys");
}

/** Un navigateur : garde ses cookies et parle à l'API comme le vrai. */
export class Browser {
  jar = new Map<string, string>();
  ip = `10.0.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 1e6)}`;
  async call(path: string, body?: unknown, headers: Record<string, string> = {}) {
    const text = body === undefined ? undefined : JSON.stringify(body);
    const res = await handle(new Request(`https://test.local/api/${path}`, {
      method: text === undefined ? "GET" : "POST", body: text,
      headers: {
        cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "), "x-client-ip": this.ip,
        ...(text === undefined ? {} : { origin: "https://test.local", "content-length": String(Buffer.byteLength(text)) }), ...headers,
      },
    }), path);
    for (const c of res.headers.getSetCookie()) {
      const [, k, v] = /^([^=]+)=([^;]*)/.exec(c)!;
      if (v) this.jar.set(k!, v); else this.jar.delete(k!);
    }
    return { status: res.status, body: await res.json(), cookies: res.headers.getSetCookie() };
  }
  async ok(path: string, body?: unknown) {
    const r = await this.call(path, body);
    if (r.status !== 200) throw new Error(`${path} : ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  }
}

export function unbase32(s: string): Buffer {
  const bits = [...s].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
}

export async function enroll(b: Browser, email: string, password: string) {
  const r = await b.ok("staff/login", { email, password });
  const secret = unbase32(r.secret);
  await b.ok("staff/code", { code: totp(secret, Math.floor(Date.now() / 30_000)) });
  return secret;
}

export async function newAdmin(email = "admin@exemple.fr") {
  const b = new Browser();
  await createAdmin(email, "Admin Exemple", "mot-de-passe-admin");
  await enroll(b, email, "mot-de-passe-admin");
  return b;
}

export const application = (name: string) => ({
  email: `${name.toLowerCase()}@exemple.fr`, password: "mot-de-passe-long", fullName: `${name} Exemple`,
  displayName: name, structure: "CAARUD fictif", job: "Intervenant RDR",
});

export async function newSpecialist(admin: Browser, name: string) {
  const b = new Browser();
  await b.ok("staff/apply", application(name));
  const { id } = (await admin.ok("admin/staff")).find((s: { displayName: string }) => s.displayName === name);
  await admin.ok("admin/decide", { id, decision: { action: "approve", checks: CHECK_KEYS } });
  await enroll(b, `${name.toLowerCase()}@exemple.fr`, "mot-de-passe-long");
  return { b, id: id as string };
}

export const ask = (over = {}) => ({ pseudo: "Loutre 27", subject: "Un mélange", state: "ok", firstWord: "PHRASE-SECRETE", ...over });
export const firstInQueue = async (s: Browser) => (await s.ok("staff/state")).queue[0].id as string;
