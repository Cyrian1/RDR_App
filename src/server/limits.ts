import { createHmac, randomBytes } from "node:crypto";
import { AppError } from "./errors";

/**
 * Freins contre les abus, en mémoire et par serveur. Les adresses IP ne sont ni stockées
 * ni journalisées : seule une empreinte, avec un sel perdu au redémarrage, sert de compteur.
 */
const g = globalThis as unknown as { __limits?: { salt: Buffer; hits: Map<string, { n: number; until: number }> } };
const state = (g.__limits ??= { salt: randomBytes(32), hits: new Map() });

export function limit(name: string, who: string, max: number, seconds: number) {
  const now = Date.now();
  if (state.hits.size > 50_000) for (const [k, v] of state.hits) if (v.until < now) state.hits.delete(k);
  const key = createHmac("sha256", state.salt).update(`${name}\0${who}`).digest("base64");
  const hit = state.hits.get(key);
  if (!hit || hit.until < now) state.hits.set(key, { n: 1, until: now + seconds * 1000 });
  else if (++hit.n > max) throw new AppError(429, "Trop d’essais. Patientez un peu avant de recommencer.");
}
