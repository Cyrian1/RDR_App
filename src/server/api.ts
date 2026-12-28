import { z } from "zod";
import { CHECK_KEYS, MAX_MESSAGE, OUTCOMES, RATINGS, REPORT_REASONS, STATE_KEYS, SUBJECTS } from "../lib/texts";
import * as accounts from "./accounts";
import * as chats from "./chats";
import { db } from "./db";
import { env } from "./env";
import { AppError, unauthorized } from "./errors";
import { hours, isOpen } from "./hours";
import { limit } from "./limits";
import * as reports from "./reports";
import * as sessions from "./sessions";
import * as staff from "./staff";

type Ctx = {
  ip: string;
  visitorToken: string | null;
  staffToken: string | null;
  setCookie(kind: sessions.Kind, token: string | null): void;
};
type Handler = (ctx: Ctx, body: unknown) => Promise<unknown>;

const text = (max: number) => z.string().trim().min(1).max(max);
const pseudo = text(24);
const id = z.uuid();
const userPassword = z.string().min(10, "Choisissez un mot de passe d’au moins 10 caractères.").max(200);
const staffPassword = z.string().min(12, "Choisissez un mot de passe d’au moins 12 caractères.").max(200);

/** Relie un schéma à son traitement : aucun traitement ne reçoit de donnée non vérifiée. */
const on = <S extends z.ZodType>(schema: S, fn: (ctx: Ctx, body: z.infer<S>) => Promise<unknown>): Handler =>
  (ctx, body) => fn(ctx, schema.parse(body));
const nothing = z.unknown();

async function visitor(ctx: Ctx) {
  const s = await sessions.visitorSession(ctx.visitorToken);
  if (!s) throw unauthorized();
  return s;
}
async function user(ctx: Ctx) {
  const s = await visitor(ctx);
  if (!s.userId) throw unauthorized();
  return s.userId;
}
const specialist = (ctx: Ctx) => sessions.requireStaff(ctx.staffToken, "specialist");
const admin = (ctx: Ctx) => sessions.requireStaff(ctx.staffToken, "admin");

/** Toutes les routes, au même endroit. Aucun identifiant dans l'URL, donc aucun dans les journaux. */
export const routes: Record<string, Handler> = {
  /* ---------- Usager ---------- */
  "GET visitor/state": async (ctx) => {
    const s = await sessions.visitorSession(ctx.visitorToken);
    return {
      open: isOpen(), hours: hours(),
      user: s?.userId ? await accounts.profile(s.userId) : null,
      chat: s ? await chats.visitorChat(s) : null,
    };
  },
  "POST visitor/start": on(
    z.union([
      z.strictObject({ pseudo, minor: z.literal(true) }),
      z.strictObject({ pseudo, subject: z.enum(SUBJECTS), state: z.enum(STATE_KEYS), firstWord: z.string().trim().max(MAX_MESSAGE).optional() }),
    ]),
    async (ctx, body) => {
      if (!isOpen()) throw new AppError(409, "Le chat est fermé pour le moment.");
      limit("start", ctx.ip, 40, 3600) /* large : un opérateur mobile partage une adresse entre beaucoup de gens */;
      const token = await chats.startChat(await sessions.visitorSession(ctx.visitorToken), body);
      if (token) ctx.setCookie("visitor", token);
    }),
  "POST visitor/message": on(z.strictObject({ text: text(MAX_MESSAGE) }), async (ctx, { text }) => {
    const s = await visitor(ctx);
    limit("message", s.hash.toString("hex"), 20, 20);
    await chats.visitorSend(s, text);
  }),
  "POST visitor/end": on(nothing, async (ctx) => chats.visitorEnd(await visitor(ctx))),
  "POST visitor/discard": on(nothing, async (ctx) => chats.visitorDiscard(await visitor(ctx))),
  "POST visitor/leave": on(nothing, async (ctx) => chats.visitorLeave(await visitor(ctx))),
  "POST visitor/keep": on(nothing, async (ctx) => {
    const s = await visitor(ctx);
    if (!s.userId) throw unauthorized();
    if (!(await chats.visitorKeep(db(), s.hash, s.userId))) throw new AppError(409, "Cette discussion est déjà effacée.");
  }),
  "POST visitor/rating": on(z.strictObject({ value: z.enum(RATINGS) }), async (ctx, { value }) => {
    limit("rating", (await visitor(ctx)).hash.toString("hex"), 3, 3600);
    await chats.count(db(), "rating", value);
  }),
  "POST visitor/report": on(
    z.strictObject({ reason: z.enum(REPORT_REASONS), note: z.string().trim().max(MAX_MESSAGE), share: z.boolean() }),
    async (ctx, body) => {
      const s = await visitor(ctx);
      limit("report", s.hash.toString("hex"), 5, 3600);
      return reports.createReport(s, body);
    }),
  "POST visitor/report/follow": on(z.strictObject({ code: text(40) }), async (ctx, { code }) => {
    limit("follow", ctx.ip, 30, 900);
    return reports.followReport(code);
  }),
  /** « Quitter vite » et déconnexion : la discussion se termine et la session disparaît. */
  "POST visitor/quit": on(nothing, async (ctx) => {
    ctx.setCookie("visitor", null);
    const s = await sessions.visitorSession(ctx.visitorToken);
    if (!s) return;
    await chats.visitorEnd(s);
    await chats.visitorLeave(s);
    await sessions.deleteSession(db(), ctx.visitorToken!);
  }),
  "POST visitor/signup": on(z.strictObject({ pseudo, password: userPassword, keep: z.boolean() }), async (ctx, b) => {
    limit("signup", ctx.ip, 20, 3600);
    ctx.setCookie("visitor", await accounts.createAccount(await sessions.visitorSession(ctx.visitorToken), b.pseudo, b.password, b.keep));
  }),
  "POST visitor/login": on(z.strictObject({ pseudo, password: z.string().min(1).max(200), keep: z.boolean() }), async (ctx, b) => {
    limit("login-ip", ctx.ip, 20, 900);
    limit("login", b.pseudo.toLowerCase(), 10, 900);
    ctx.setCookie("visitor", await accounts.login(await sessions.visitorSession(ctx.visitorToken), b.pseudo, b.password, b.keep));
  }),
  "GET visitor/history": async (ctx) => chats.listHistory(await user(ctx)),
  "POST visitor/history/read": on(z.strictObject({ id }), async (ctx, b) => chats.readHistory(await user(ctx), b.id)),
  "POST visitor/history/delete": on(z.strictObject({ id }), async (ctx, b) => chats.deleteHistory(await user(ctx), b.id)),
  "POST visitor/settings": on(z.strictObject({ keepHistory: z.boolean() }), async (ctx, b) => accounts.setKeepHistory(await user(ctx), b.keepHistory)),
  "POST visitor/account/delete": on(nothing, async (ctx) => {
    const s = await visitor(ctx);
    const userId = await user(ctx);
    await chats.visitorDiscard(s);
    await accounts.deleteAccount(userId);
    ctx.setCookie("visitor", null);
  }),

  /* ---------- Spécialiste ---------- */
  "POST staff/apply": on(
    z.strictObject({
      email: z.email("Vérifiez l’adresse e-mail.").max(200), password: staffPassword, fullName: text(100),
      displayName: text(40), structure: text(200), job: text(100),
    }),
    async (ctx, body) => {
      limit("apply", ctx.ip, 5, 3600);
      await staff.apply(body);
    }),
  "POST staff/login": on(z.strictObject({ email: text(200), password: z.string().min(1).max(200) }), async (ctx, b) => {
    limit("staff-login-ip", ctx.ip, 20, 900);
    limit("staff-login", b.email.toLowerCase(), 10, 900);
    const result = await staff.login(b.email, b.password);
    if (!("token" in result)) return result;
    const { token, ...rest } = result;
    ctx.setCookie("staff", token);
    return rest;
  }),
  "POST staff/code": on(z.strictObject({ code: z.string().regex(/^\d{6}$/, "Le code comporte 6 chiffres.") }), async (ctx, { code }) => {
    limit("code-ip", ctx.ip, 20, 900);
    limit("code", ctx.staffToken ?? ctx.ip, 5, 900);
    ctx.setCookie("staff", await staff.confirmCode(ctx.staffToken, code));
  }),
  "GET staff/me": async (ctx) => {
    const s = await sessions.staffSession(ctx.staffToken);
    return s ? { role: s.role, name: s.full_name } : null;
  },
  "POST staff/logout": on(nothing, async (ctx) => {
    ctx.setCookie("staff", null);
    const s = await sessions.staffSession(ctx.staffToken);
    if (s) await staff.logout(s, ctx.staffToken!);
  }),
  "GET staff/state": async (ctx) => chats.staffState(await specialist(ctx)),
  "POST staff/available": on(z.strictObject({ on: z.boolean() }), async (ctx, b) => staff.setAvailable(await specialist(ctx), b.on)),
  "POST staff/take": on(z.strictObject({ id }), async (ctx, b) => {
    const s = await specialist(ctx);
    await chats.takeChat(s, b.id);
    await staff.audit(db(), s.id, "take_chat");
  }),
  "POST staff/message": on(z.strictObject({ text: text(MAX_MESSAGE) }), async (ctx, b) => {
    const s = await specialist(ctx);
    limit("message", s.id, 30, 20);
    await chats.staffSend(s, b.text);
  }),
  "POST staff/end": on(z.strictObject({ outcome: z.enum(OUTCOMES) }), async (ctx, b) => {
    const s = await specialist(ctx);
    await chats.staffEnd(s, b.outcome);
    await staff.audit(db(), s.id, "end_chat");
  }),

  /* ---------- Administrateur ---------- */
  "GET admin/staff": async (ctx) => { await admin(ctx); return staff.listStaff(); },
  "POST admin/decide": on(
    z.strictObject({
      id,
      decision: z.discriminatedUnion("action", [
        z.strictObject({ action: z.literal("approve"), checks: z.array(z.enum(CHECK_KEYS)) }),
        z.strictObject({ action: z.enum(["refuse", "suspend", "restore"]), note: z.string().max(500) }),
      ]),
    }),
    async (ctx, b) => staff.decide(await admin(ctx), b.id, b.decision)),
  "GET admin/reports": async (ctx) => { await admin(ctx); return reports.listReports(); },
  "POST admin/reports/read": on(z.strictObject({ id }), async (ctx, b) => reports.readCopy(await admin(ctx), b.id)),
  "POST admin/reports/reply": on(z.strictObject({ id, reply: text(MAX_MESSAGE) }), async (ctx, b) => reports.replyReport(await admin(ctx), b.id, b.reply)),
};

const MAX_BODY = 32 * 1024;

export async function handle(req: Request, path: string): Promise<Response> {
  const headers = new Headers({ "Cache-Control": "no-store" });
  const reply = (status: number, body: unknown) => Response.json(body ?? null, { status, headers });
  const route = `${req.method} ${path}`;
  const handler = Object.hasOwn(routes, route) ? routes[route] : undefined;
  if (!handler) return reply(404, { error: "Page introuvable." });
  try {
    let body: unknown;
    if (req.method === "POST") {
      // Avec SameSite=Strict, bloque les requêtes déclenchées depuis un autre site.
      if (req.headers.get("origin") !== env.origin) throw new AppError(403, "Requête refusée.");
      if (Number(req.headers.get("content-length") ?? MAX_BODY + 1) > MAX_BODY) throw new AppError(413, "Message trop long.");
      try { body = JSON.parse((await req.text()) || "null"); } catch { throw new AppError(400, "Requête illisible."); }
    }
    const cookies = req.headers.get("cookie");
    return reply(200, await handler({
      ip: req.headers.get("x-client-ip") ?? "",
      visitorToken: sessions.readCookie(cookies, "visitor"),
      staffToken: sessions.readCookie(cookies, "staff"),
      setCookie: (kind, token) => headers.append("Set-Cookie", sessions.cookieHeader(kind, token)),
    }, body));
  } catch (e) {
    headers.delete("Set-Cookie");
    if (e instanceof AppError) return reply(e.status, { error: e.message });
    if (e instanceof z.ZodError) {
      const own = e.issues.find((i) => i.message.endsWith("."))?.message; // nos phrases, pas celles de zod
      return reply(400, { error: own ?? "Vérifiez les champs et réessayez." });
    }
    // Ni message d'erreur ni valeur : ils pourraient contenir un extrait de discussion.
    const err = e as { name?: string; code?: string; stack?: string };
    console.error("erreur", route, err.name, err.code ?? "", err.stack?.split("\n").filter((l) => l.startsWith("    at ")).slice(0, 4).join("\n"));
    return reply(500, { error: "Un problème est survenu. Réessayez." });
  }
}
