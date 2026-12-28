import { createServer, type IncomingMessage } from "node:http";
import next from "next";
import { closeDb, migrate } from "./src/server/db";
import { checkEnv, env } from "./src/server/env";
import { attachGateway } from "./src/server/gateway";
import { purge } from "./src/server/maintenance";

try { process.loadEnvFile(); } catch { /* pas de .env : variables fournies par l'hébergeur */ }
process.env.NEXT_TELEMETRY_DISABLED = "1";

/** Adresse vue par le dernier proxy de confiance ; ce que le visiteur prétend est ignoré. */
function clientIp(req: IncomingMessage): string {
  const chain = String(req.headers["x-forwarded-for"] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return (env.trustedProxies > 0 && chain.at(-env.trustedProxies)) || req.socket.remoteAddress || "";
}

checkEnv();
await migrate();

const dev = process.env.NODE_ENV !== "production";
const port = Number(process.env.PORT ?? 3000);
const app = next({ dev });
await app.prepare();
const handle = app.getRequestHandler();

const server = createServer((req, res) => {
  req.headers["x-client-ip"] = clientIp(req);
  void handle(req, res);
});
const closeGateway = attachGateway(server);

let purging = false;
const timer = setInterval(async () => {
  if (purging) return;
  purging = true;
  try { await purge(); } catch (e) { console.error("purge en échec", (e as { code?: string }).code ?? (e as Error).name); }
  purging = false;
}, 60_000);

server.listen(port, () => console.log(`Prêt sur ${env.origin} (port ${port})`));

for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.once(sig, async () => {
    clearInterval(timer);
    server.close();
    await closeGateway();
    await closeDb();
    process.exit(0);
  });
}
