import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket } from "ws";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { HANDOVER } from "../src/lib/texts";
import { closeDb, db, keysDb } from "../src/server/db";
import { attachGateway } from "../src/server/gateway";
import { purge } from "../src/server/maintenance";
import { application, ask, Browser, firstInQueue, newAdmin, newSpecialist, reset } from "./helpers";

let admin: Browser;
let camille: { b: Browser; id: string };
let sacha: { b: Browser; id: string };
beforeAll(async () => {
  await reset();
  admin = await newAdmin();
  camille = await newSpecialist(admin, "Camille");
  sacha = await newSpecialist(admin, "Sacha");
});
beforeEach(async () => {
  await db().query("DELETE FROM chats");
  await db().query("DELETE FROM reports");
  await db().query("DELETE FROM users"); // un TRUNCATE CASCADE viderait aussi les sessions
  await keysDb().query("TRUNCATE chat_keys");
  await db().query("UPDATE staff SET last_seen_at = now(), available = true");
});
afterAll(closeDb);

const n = async (table: string, pool = db()) => (await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
async function chatting(who = camille, over = {}) {
  const v = new Browser();
  await v.ok("visitor/start", ask(over));
  await who.b.ok("staff/take", { id: await firstInQueue(who.b) });
  return v;
}
const state = async (v: Browser) => (await v.ok("visitor/state")).chat;

describe("séance sans compte", () => {
  it("se déroule du début à la fin, puis disparaît des deux bases (E1, E4)", async () => {
    const v = new Browser();
    await v.ok("visitor/start", ask());
    expect(await state(v)).toMatchObject({ status: "waiting", ahead: 0, staffPresent: true });
    await camille.b.ok("staff/take", { id: await firstInQueue(camille.b) });
    await v.ok("visitor/message", { text: "Merci" });
    await camille.b.ok("staff/message", { text: "Je vous écoute" });
    const chat = await state(v);
    expect(chat.staffName).toBe("Camille");
    expect(chat.messages.map((m: { text: string }) => m.text)).toEqual(
      ["PHRASE-SECRETE", "Bonjour, je suis Camille. On avance à votre rythme.", "Merci", "Je vous écoute"]);

    await v.ok("visitor/end", null);
    expect((await state(v)).status).toBe("closed");
    expect((await camille.b.ok("staff/state")).current).toBeNull();
    expect((await camille.b.call("staff/message", { text: "encore" })).status).toBe(409);
    await v.ok("visitor/discard", null);
    expect(await state(v)).toBeNull();
    expect([await n("chats"), await n("messages"), await n("chat_keys", keysDb())]).toEqual([0, 0, 0]);
  });

  it("n'écrit aucun contenu en clair, et une copie est illisible sans la clé (E3)", async () => {
    const v = await chatting();
    const dump = JSON.stringify([(await db().query("SELECT * FROM chats")).rows, (await db().query("SELECT * FROM messages")).rows]
      .flat().map((r) => Object.values(r).map((x) => (Buffer.isBuffer(x) ? x.toString("latin1") : x))));
    for (const secret of ["PHRASE-SECRETE", "Loutre", "Un mélange", "Camille"]) expect(dump).not.toContain(secret);
    await keysDb().query("TRUNCATE chat_keys");
    expect(await state(v)).toBeNull();
  });

  it("n'écrit rien d'une discussion dans les journaux, même en cas de panne (E6)", async () => {
    const lines: unknown[] = [];
    const spies = (["log", "error", "warn"] as const).map((k) => vi.spyOn(console, k).mockImplementation((...a) => { lines.push(...a); }));
    const v = await chatting();
    await db().query("ALTER TABLE messages RENAME TO messages_x");
    expect((await v.call("visitor/message", { text: "PHRASE-SECRETE" })).status).toBe(500);
    await db().query("ALTER TABLE messages_x RENAME TO messages");
    spies.forEach((s) => s.mockRestore());
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join(" ")).not.toContain("PHRASE-SECRETE");
  });

  it("sort de la file si l'usager annule", async () => {
    const v = new Browser();
    await v.ok("visitor/start", ask());
    await v.ok("visitor/end", null);
    expect(await n("chats")).toBe(0);
  });

  it("« Quitter vite » efface la discussion et la session (E11)", async () => {
    const v = await chatting();
    const token = new Map(v.jar);
    await v.ok("visitor/quit", null);
    expect([await n("chats"), v.jar.size]).toEqual([0, 0]);
    v.jar = token;
    expect((await v.call("visitor/message", { text: "x" })).status).toBe(401);
  });

  it("fait passer d'abord les personnes qui vont mal", async () => {
    for (const [pseudo, st] of [["A", "ok"], ["B", "bad"], ["C", "urgent"], ["D", "bad"]] as const) {
      await new Browser().ok("visitor/start", ask({ pseudo, state: st }));
    }
    const { queue } = await camille.b.ok("staff/state");
    expect(queue.map((p: { pseudo: string }) => p.pseudo)).toEqual(["C", "B", "D", "A"]);
  });
});

describe("mineurs (E10)", () => {
  it("passent en priorité, sont signalés, et rien n'est gardé après la fin", async () => {
    const v = new Browser();
    await new Browser().ok("visitor/start", ask());
    await v.ok("visitor/start", { pseudo: "Galet 5", minor: true });
    const { queue } = await camille.b.ok("staff/state");
    expect(queue[0]).toMatchObject({ pseudo: "Galet 5", minor: true, state: "urgent" });
    await camille.b.ok("staff/take", { id: queue[0].id });
    expect((await state(v)).messages[0].text).toContain("le 15 ou le 112");
    await camille.b.ok("staff/end", { outcome: "Je l’ai orientée vers un service pour jeunes" });
    expect(await state(v)).toBeNull();
    expect(await n("chats")).toBe(1);
  });
});

describe("droits d'accès (E7, E8)", () => {
  it("un compte non approuvé n'obtient aucune session", async () => {
    const b = new Browser();
    await b.ok("staff/apply", application("Alix"));
    expect(await b.ok("staff/login", { email: "alix@exemple.fr", password: "mot-de-passe-long" })).toEqual({ step: "pending" });
    expect(b.jar.size).toBe(0);
  });

  it("le mot de passe seul, sans le code, ne donne accès à rien", async () => {
    const b = new Browser();
    expect(await b.ok("staff/login", { email: "camille@exemple.fr", password: "mot-de-passe-long" })).toEqual({ step: "code" });
    expect((await b.call("staff/state")).status).toBe(401);
    expect((await b.call("staff/code", { code: "000000" })).status).toBe(401);
  });

  it("chaque route refuse les personnes qui n'y ont pas droit", async () => {
    const v = await chatting();
    const id = "00000000-0000-4000-8000-000000000000";
    const staffRoutes: [string, unknown?][] = [["staff/state"], ["staff/take", { id }], ["staff/message", { text: "x" }],
      ["staff/end", { outcome: "La personne a eu ses réponses" }], ["staff/available", { on: true }]];
    const adminRoutes: [string, unknown?][] = [["admin/staff"], ["admin/decide", { id, decision: { action: "suspend", note: "x" } }],
      ["admin/reports"], ["admin/reports/read", { id }], ["admin/reports/reply", { id, reply: "x" }]];
    for (const [path, body] of [...staffRoutes, ...adminRoutes]) expect((await v.call(path, body)).status, path).toBe(401);
    for (const [path, body] of staffRoutes) expect((await admin.call(path, body)).status, `admin ${path}`).toBe(403);
    for (const [path, body] of adminRoutes) expect((await camille.b.call(path, body)).status, `spécialiste ${path}`).toBe(403);
    for (const path of ["visitor/message", "visitor/history/read", "visitor/keep", "visitor/report"]) {
      const body = path.endsWith("message") ? { text: "x" } : path.endsWith("read") ? { id } : path.endsWith("report") ? { reason: "Autre", note: "", share: false } : null;
      expect((await new Browser().call(path, body)).status, path).toBe(401);
    }
  });

  it("un autre spécialiste ne voit pas la séance et ne peut pas y écrire", async () => {
    await chatting();
    const s = await sacha.b.ok("staff/state");
    expect([s.queue, s.current]).toEqual([[], null]);
    expect((await sacha.b.call("staff/message", { text: "x" })).status).toBe(409);
  });

  it("une demande n'est prise qu'une fois, même par deux personnes en même temps", async () => {
    await new Browser().ok("visitor/start", ask());
    const id = await firstInQueue(camille.b);
    const r = await Promise.all([camille.b.call("staff/take", { id }), sacha.b.call("staff/take", { id })]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
  });

  it("un spécialiste mène une séance à la fois", async () => {
    await chatting();
    await new Browser().ok("visitor/start", ask());
    const r = await camille.b.call("staff/take", { id: await firstInQueue(camille.b) });
    expect([r.status, r.body.error]).toEqual([409, "Terminez d’abord votre séance en cours."]);
  });

  it("refuse les requêtes venues d'un autre site et les cookies sont protégés", async () => {
    const v = new Browser();
    expect((await v.call("visitor/start", ask(), { origin: "https://ailleurs.example" })).status).toBe(403);
    const { cookies } = await v.call("visitor/start", ask());
    expect(cookies[0]).toMatch(/^__Host-a=.+; Path=\/; HttpOnly; SameSite=Strict; Secure$/);
  });
});

describe("administrateur", () => {
  it("ne peut pas approuver sans tous les contrôles", async () => {
    await new Browser().ok("staff/apply", application("Noa"));
    const noa = (await admin.ok("admin/staff")).find((s: { displayName: string }) => s.displayName === "Noa");
    expect((await admin.call("admin/decide", { id: noa.id, decision: { action: "approve", checks: ["identity"] } })).status).toBe(400);
  });

  it("suspend aussitôt : accès coupé, l'usager retourne dans la file", async () => {
    const lou = await newSpecialist(admin, "Lou");
    const v = await chatting(lou);
    await admin.ok("admin/decide", { id: lou.id, decision: { action: "suspend", note: "Précaution" } });
    expect((await lou.b.call("staff/state")).status).toBe(401);
    expect((await state(v)).status).toBe("waiting");
    await sacha.b.ok("staff/take", { id: await firstInQueue(sacha.b) });
    const chat = await state(v);
    expect(chat.staffName).toBe("Sacha");
    expect(chat.messages.map((m: { text: string }) => m.text)).toContain(HANDOVER);
  });

  it("ne reçoit jamais de mot de passe ni de secret", async () => {
    expect(JSON.stringify(await admin.ok("admin/staff"))).not.toMatch(/password|totp|hash/i);
  });
});

describe("compte usager (E15 à E18)", () => {
  const account = { pseudo: "Loutre 27", password: "une phrase secrète" };

  it("garde la discussion seulement si on le demande, et la rend au bon compte", async () => {
    const v = await chatting();
    await camille.b.ok("staff/end", { outcome: "La personne a eu ses réponses" });
    await v.ok("visitor/signup", { ...account, keep: true });
    await v.ok("visitor/leave", null);
    const [item] = await v.ok("visitor/history");
    expect(item).toMatchObject({ subject: "Un mélange", staffName: "Camille" });
    expect((await v.ok("visitor/history/read", { id: item.id }))[0].text).toBe("PHRASE-SECRETE");

    const other = new Browser();
    await other.ok("visitor/signup", { pseudo: "Galet 5", password: "une autre phrase", keep: false });
    expect((await other.call("visitor/history/read", { id: item.id })).status).toBe(404);
    await other.ok("visitor/history/delete", { id: item.id });

    const later = new Browser();
    await later.ok("visitor/login", { ...account, pseudo: " loutre 27", keep: false });
    expect(await later.ok("visitor/history")).toHaveLength(1);
    await later.ok("visitor/account/delete", null);
    expect([await n("users WHERE id IS NOT NULL"), await n("chats"), await n("chat_keys", keysDb())]).toEqual([1, 0, 0]);
  });

  it("n'enregistre rien par défaut, et enregistre une fois l'historique activé", async () => {
    const v = new Browser();
    await v.ok("visitor/signup", { ...account, keep: false });
    const session = async () => {
      await v.ok("visitor/start", ask());
      await camille.b.ok("staff/take", { id: await firstInQueue(camille.b) });
      await v.ok("visitor/end", null);
      await v.ok("visitor/leave", null);
      return (await v.ok("visitor/history")).length;
    };
    expect(await session()).toBe(0);
    await v.ok("visitor/settings", { keepHistory: true });
    expect(await session()).toBe(1);
  });

  it("refuse un mauvais mot de passe et un pseudo déjà pris, sans stocker le pseudo en clair", async () => {
    await new Browser().ok("visitor/signup", { ...account, keep: false });
    expect((await new Browser().call("visitor/login", { ...account, password: "faux", keep: false })).status).toBe(401);
    expect((await new Browser().call("visitor/signup", { ...account, pseudo: "LOUTRE 27", keep: false })).status).toBe(409);
    const { rows } = await db().query("SELECT pseudo_enc, pseudo_lookup FROM users");
    expect(Buffer.concat(Object.values(rows[0])).includes("outre")).toBe(false);
  });

  it("bloque après trop d'essais", async () => {
    const b = new Browser();
    const tries = await Promise.all(Array.from({ length: 11 }, () => b.call("visitor/login", { pseudo: "Cible", password: "x", keep: false })));
    expect(tries.map((r) => r.status).sort()).toEqual([...Array(10).fill(401), 429]);
  });
});

describe("signalement", () => {
  const report = { reason: "Propos jugeants", note: "NOTE-SECRETE", share: true };
  const reports = async () => (await admin.ok("admin/reports"));

  it("se fait sans compte, survit à l'effacement du chat et reçoit une réponse", async () => {
    const v = await chatting();
    const { code } = await v.ok("visitor/report", report);
    expect(code).toMatch(/^([A-Z2-7]{4}-){3}[A-Z2-7]{4}$/);
    await v.ok("visitor/quit", null);
    expect(await n("chats")).toBe(0);

    const [r] = await reports();
    expect(r).toMatchObject({ reason: "Propos jugeants", note: "NOTE-SECRETE", staffName: "Camille Exemple", hasCopy: true, closedAt: null });
    expect((await admin.ok("admin/reports/read", { id: r.id }))[0].text).toBe("PHRASE-SECRETE");
    expect(await n("audit WHERE action = 'read_report_copy'")).toBe(1);

    const later = new Browser();
    expect((await later.ok("visitor/report/follow", { code })).reply).toBeNull();
    await admin.ok("admin/reports/reply", { id: r.id, reply: "Merci, nous avons agi." });
    expect((await later.ok("visitor/report/follow", { code: code.toLowerCase().replaceAll("-", " ") })).reply).toBe("Merci, nous avons agi.");
    // La copie de l'échange disparaît avec sa clé ; il ne reste que la clé du signalement.
    expect((await admin.call("admin/reports/read", { id: r.id })).status).toBe(404);
    expect([await n("reports WHERE copy_enc IS NOT NULL"), await n("chat_keys", keysDb())]).toEqual([0, 1]);
    expect((await admin.call("admin/reports/reply", { id: r.id, reply: "x" })).status).toBe(409);
    expect((await later.call("visitor/report/follow", { code: "AAAA-AAAA-AAAA-AAAA" })).status).toBe(404);
  });

  it("ne joint pas l'échange sans accord et n'écrit rien en clair", async () => {
    const v = await chatting();
    const { code } = await v.ok("visitor/report", { ...report, share: false });
    const [r] = await reports();
    expect(r.hasCopy).toBe(false);
    expect((await admin.call("admin/reports/read", { id: r.id })).status).toBe(404);
    const raw = Object.values((await db().query("SELECT * FROM reports")).rows[0]).map((x) => (Buffer.isBuffer(x) ? x.toString("latin1") : String(x))).join();
    for (const secret of ["NOTE-SECRETE", code, code.replaceAll("-", "")]) expect(raw).not.toContain(secret);
  });

  it("n'est possible qu'avec une discussion, et n'en laisse rien si l'envoi échoue", async () => {
    const v = new Browser();
    await v.ok("visitor/start", ask());
    expect((await v.call("visitor/report", report)).status).toBe(409); // personne n'a encore répondu
    expect(await n("chat_keys", keysDb())).toBe(1);
  });

  it("respecte les durées", async () => {
    const v = await chatting();
    await v.ok("visitor/report", report);
    await v.ok("visitor/quit", null);
    await db().query("UPDATE reports SET created_at = now() - interval '89 days'"); await purge();
    expect((await reports())[0].hasCopy).toBe(true);
    await db().query("UPDATE reports SET created_at = now() - interval '91 days'"); await purge();
    expect((await reports())[0]).toMatchObject({ hasCopy: false, note: "NOTE-SECRETE" });
    await admin.ok("admin/reports/reply", { id: (await reports())[0].id, reply: "ok" });
    await db().query("UPDATE reports SET closed_at = now() - interval '31 days'"); await purge();
    expect([await n("reports"), await n("chat_keys", keysDb())]).toEqual([0, 0]);
  });
});

describe("temps réel", () => {
  it("prévient les bonnes personnes, sans contenu, et refuse les inconnus", async () => {
    const server = createServer();
    const stop = attachGateway(server);
    await new Promise<void>((ok) => server.listen(0, ok));
    const url = `ws://localhost:${(server.address() as AddressInfo).port}/ws`;
    const connect = (b: Browser, kind: string, origin = "https://test.local") => new Promise<{ ws?: WebSocket; got: string[] }>((ok) => {
      const got: string[] = [];
      const ws = new WebSocket(`${url}?k=${kind}`, { origin, headers: { cookie: [...b.jar].map(([k, v]) => `${k}=${v}`).join("; ") } });
      ws.on("message", (m) => got.push(String(m)));
      ws.on("open", () => ok({ ws, got }));
      ws.on("error", () => ok({ got }));
    });
    try {
      const v = await chatting();
      expect((await connect(new Browser(), "visitor")).ws).toBeUndefined();
      expect((await connect(v, "staff")).ws).toBeUndefined();
      expect((await connect(v, "visitor", "https://ailleurs.example")).ws).toBeUndefined();
      const [mine, his, other] = [await connect(v, "visitor"), await connect(camille.b, "staff"), await connect(sacha.b, "staff")];
      await new Promise((ok) => setTimeout(ok, 200)); // le premier signal suit l'ouverture de l'écoute
      for (const c of [mine, his, other]) c.got.length = 0;
      mine.ws!.send("typing");
      await vi.waitFor(() => expect(his.got).toEqual(["typing"]));
      await v.ok("visitor/message", { text: "PHRASE-SECRETE" });
      await vi.waitFor(() => expect([mine.got, his.got]).toEqual([["refresh"], ["typing", "refresh"]]));
      expect(other.got).toEqual([]);
    } finally {
      await stop();
      server.close();
    }
  });
});

describe("effacement automatique", () => {
  const age = (col: string, t: string) => db().query(`UPDATE chats SET ${col} = now() - interval '${t}'`);

  it("respecte chaque délai", async () => {
    await chatting();
    await age("last_activity_at", "59 minutes"); await purge();
    expect(await n("chats")).toBe(1);
    await age("last_activity_at", "61 minutes"); await purge();
    expect([await n("chats"), await n("chat_keys", keysDb())]).toEqual([0, 0]);

    const v = await chatting();
    await v.ok("visitor/end", null);
    await age("closed_at", "14 minutes"); await purge();
    expect(await n("chats")).toBe(1);
    await age("closed_at", "16 minutes"); await purge();
    expect(await n("chats")).toBe(0);

    await new Browser().ok("visitor/start", ask());
    await age("created_at", "3 hours"); await purge(); // attend encore, page ouverte
    expect(await n("chats")).toBe(1);
    await age("visitor_seen_at", "16 minutes"); await purge();
    expect(await n("chats")).toBe(0);
  });

  it("supprime un compte inactif depuis 12 mois avec ses discussions, pas les autres", async () => {
    const v = await chatting();
    await v.ok("visitor/end", null);
    await v.ok("visitor/signup", { pseudo: "Vieux", password: "une phrase secrète", keep: true });
    await purge();
    expect([await n("users"), await n("chats")]).toEqual([1, 1]);
    await db().query("UPDATE users SET last_login_at = now() - interval '13 months'");
    await purge();
    expect([await n("users"), await n("chats"), await n("chat_keys", keysDb())]).toEqual([0, 0, 0]);
  });

  it("rend la séance à la file si le spécialiste disparaît", async () => {
    const v = await chatting();
    await db().query("UPDATE staff SET last_seen_at = now() - interval '6 minutes' WHERE id = $1", [camille.id]);
    await purge();
    expect((await state(v)).status).toBe("waiting");
  });
});
