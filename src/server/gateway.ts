import type { IncomingMessage, Server } from "node:http";
import pg from "pg";
import { WebSocketServer, type WebSocket } from "ws";
import { signal, staffTarget, visitorTarget, type Signal, type Target } from "./bus";
import { typingPeer } from "./chats";
import { db } from "./db";
import { env } from "./env";
import { readCookie, staffSession, visitorSession } from "./sessions";

type Client = { ws: WebSocket; target: Target; session?: Buffer; staffId?: string; alive: boolean; lastTyping: number };
const HEARTBEAT = 30_000;
const MAX_PER_TARGET = 10;

/** /ws ne transmet que des signaux (« relis l'API », « écrit… ») : aucun message n'y passe. */
export function attachGateway(server: Server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 });
  const clients = new Set<Client>();

  server.on("upgrade", async (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname !== "/ws") return; // Next gère les siens
    socket.on("error", () => socket.destroy());
    try {
      const who = req.headers.origin === env.origin ? await identify(req, url.searchParams.get("k")) : null;
      if (!who || [...clients].filter((c) => c.target === who.target).length >= MAX_PER_TARGET) {
        socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        const client: Client = { ws, ...who, alive: true, lastTyping: 0 };
        clients.add(client);
        void seen([client]);
        ws.on("pong", () => { client.alive = true; });
        ws.on("close", () => clients.delete(client));
        ws.on("error", () => ws.terminate());
        ws.on("message", (data) => { if (String(data) === "typing") void typing(client); });
      });
    } catch {
      socket.destroy();
    }
  });

  async function typing(c: Client) {
    if (Date.now() - c.lastTyping < 1500) return;
    c.lastTyping = Date.now();
    try {
      await signal(db(), "typing", await typingPeer(c.session ? { session: c.session } : { staffId: c.staffId! }));
    } catch { /* signal de confort : on l'oublie */ }
  }

  function dispatch(payload: string) {
    const { type, to } = JSON.parse(payload) as { type: Signal; to: Target[] };
    for (const c of clients) {
      if (!to.includes(c.target) && !to.includes(c.target[0]!)) continue;
      if (type === "kick") c.ws.close(4001);
      else c.ws.send(type);
    }
  }

  async function seen(list: Client[]) {
    const sessions = list.flatMap((c) => c.session ?? []);
    const staff = list.flatMap((c) => c.staffId ?? []);
    try {
      if (sessions.length) await db().query("UPDATE chats SET visitor_seen_at = now() WHERE session_hash = ANY($1)", [sessions]);
      if (staff.length) await db().query("UPDATE staff SET last_seen_at = now() WHERE id = ANY($1)", [staff]);
    } catch { console.error("présence non enregistrée"); }
  }

  const beat = setInterval(() => {
    for (const c of clients) {
      if (!c.alive) { c.ws.terminate(); clients.delete(c); continue; }
      c.alive = false;
      c.ws.ping();
    }
    void seen([...clients]);
  }, HEARTBEAT);

  let listener: pg.Client | undefined;
  let stopped = false;
  async function listen() {
    const c = new pg.Client({ connectionString: env.databaseUrl, keepAlive: true });
    listener = c;
    let retried = false;
    const retry = () => {
      if (stopped || retried) return;
      retried = true;
      c.end().catch(() => {});
      setTimeout(() => void listen(), 2000);
    };
    c.on("error", retry);
    c.on("end", retry);
    c.on("notification", (n) => { if (n.payload) dispatch(n.payload); });
    try {
      await c.connect();
      await c.query("LISTEN bus");
      for (const x of clients) x.ws.send("refresh"); // rattrape ce qui a pu être manqué
    } catch { retry(); }
  }
  void listen();

  return async () => {
    stopped = true;
    clearInterval(beat);
    for (const c of clients) c.ws.terminate();
    await listener?.end().catch(() => {});
  };
}

async function identify(req: IncomingMessage, kind: string | null) {
  if (kind === "staff") {
    const s = await staffSession(readCookie(req.headers.cookie, "staff"));
    return s && { target: staffTarget(s.id), staffId: s.role === "specialist" ? s.id : undefined };
  }
  const v = await visitorSession(readCookie(req.headers.cookie, "visitor"));
  return v && { target: visitorTarget(v.hash), session: v.hash };
}
