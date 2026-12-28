import { env } from "./env";

export function hours() {
  const [from = 10, to = 22] = env.openHours.split("-").map(Number);
  return { from, to };
}

export function isOpen(now = new Date()): boolean {
  const { from, to } = hours();
  const h = Number(new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", hourCycle: "h23" })
    .formatToParts(now).find((p) => p.type === "hour")!.value);
  return from <= to ? h >= from && h < to : h >= from || h < to; // 18-2 passe minuit
}
