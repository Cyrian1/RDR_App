import { describe, expect, it } from "vitest";
import { checkTotp, hashPassword, open, seal, totp, verifyPassword } from "../src/server/crypto";
import { isOpen } from "../src/server/hours";

const key = Buffer.alloc(32, 1);

describe("chiffrement", () => {
  it("relit ce qu'il a chiffré, et seulement dans le même contexte", () => {
    const box = seal(key, "bonjour", "a");
    expect(box.includes("bonjour")).toBe(false);
    expect(open(key, box, "a").toString()).toBe("bonjour");
    expect(() => open(key, box, "b")).toThrow();
    expect(() => open(Buffer.alloc(32, 2), box, "a")).toThrow();
    box[box.length - 1]! ^= 1;
    expect(() => open(key, box, "a")).toThrow();
  });
  it("vérifie les mots de passe", async () => {
    const h = await hashPassword("phrase secrète");
    expect(await verifyPassword("phrase secrète", h)).toBe(true);
    expect(await verifyPassword("autre", h)).toBe(false);
    expect(await verifyPassword("phrase secrète", undefined)).toBe(false);
  });
});

describe("code à usage unique", () => {
  const secret = Buffer.from("12345678901234567890");
  it("suit les valeurs de la RFC 6238", () => {
    expect(totp(secret, Math.floor(59 / 30))).toBe("287082");
    expect(totp(secret, Math.floor(1111111109 / 30))).toBe("081804");
    expect(totp(secret, Math.floor(20000000000 / 30))).toBe("353130");
  });
  it("refuse un code déjà utilisé ou trop ancien", () => {
    const now = 1111111109_000;
    const step = checkTotp(secret, "081804", 0, now)!;
    expect(step).toBe(37037036);
    expect(checkTotp(secret, "081804", step, now)).toBeNull();
    expect(checkTotp(secret, "081804", 0, now + 90_000)).toBeNull();
  });
});

describe("horaires, heure de Paris", () => {
  it("suit l'heure d'été et d'hiver", () => {
    process.env.OPEN_HOURS = "10-22";
    expect(isOpen(new Date("2026-01-10T08:59:00Z"))).toBe(false);
    expect(isOpen(new Date("2026-01-10T09:00:00Z"))).toBe(true);
    expect(isOpen(new Date("2026-07-10T08:00:00Z"))).toBe(true);
    expect(isOpen(new Date("2026-07-10T20:00:00Z"))).toBe(false);
    process.env.OPEN_HOURS = "18-2";
    expect(isOpen(new Date("2026-01-10T00:30:00Z"))).toBe(true);
    expect(isOpen(new Date("2026-01-10T01:00:00Z"))).toBe(false);
    process.env.OPEN_HOURS = "0-24";
    expect(isOpen()).toBe(true);
  });
});
