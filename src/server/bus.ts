import type { Db } from "./db";

/**
 * Signaux temps réel via NOTIFY de Postgres : ils marchent avec plusieurs serveurs et
 * ne partent qu'une fois la transaction validée. Ils ne portent JAMAIS de contenu :
 * le navigateur relit ensuite l'API, seul endroit où les droits sont vérifiés.
 */
export type Signal = "refresh" | "typing" | "kick";
/** "v:<empreinte de session>", "s:<id du spécialiste>", ou "v" / "s" pour tous. */
export type Target = string;

export const visitorTarget = (sessionHash: Buffer): Target => `v:${sessionHash.toString("hex")}`;
export const staffTarget = (id: string): Target => `s:${id}`;

export async function signal(c: Db, type: Signal, ...targets: (Target | null)[]) {
  const to = targets.filter((t) => t !== null);
  if (to.length) await c.query("SELECT pg_notify('bus', $1)", [JSON.stringify({ type, to })]);
}

/** La file a changé : les spécialistes et les personnes en attente se mettent à jour. */
export const signalQueue = (c: Db) => signal(c, "refresh", "s", "v");
