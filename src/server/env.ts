function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Variable d'environnement manquante : ${name}`);
  return v;
}

let checked = false;

/** Lu à l'usage et non à l'import, pour que `next build` n'exige aucun secret. */
export const env = {
  get databaseUrl() { return required("DATABASE_URL"); },
  get keysDatabaseUrl() { return required("KEYS_DATABASE_URL"); },
  get masterKey() {
    const key = Buffer.from(required("MASTER_KEY"), "base64");
    if (key.length !== 32) throw new Error("MASTER_KEY doit faire 32 octets en base64");
    return key;
  },
  get origin() { return required("APP_ORIGIN").replace(/\/$/, ""); },
  get secureCookies() { return env.origin.startsWith("https://"); },
  get trustedProxies() { return Number(process.env.TRUSTED_PROXIES ?? 0); },
  get openHours() { return process.env.OPEN_HOURS || "10-22"; },
  get siteName() { return process.env.SITE_NAME || "[Nom du site]"; },
  get exitUrl() { return process.env.EXIT_URL || "https://meteofrance.com"; },
};

/** Refuse de démarrer avec une configuration dangereuse. */
export function checkEnv() {
  if (checked) return;
  void env.masterKey;
  if (env.databaseUrl === env.keysDatabaseUrl) {
    throw new Error("KEYS_DATABASE_URL doit désigner une autre base que DATABASE_URL");
  }
  const { protocol, hostname } = new URL(env.origin);
  if (process.env.NODE_ENV === "production" && protocol !== "https:" && hostname !== "localhost") {
    throw new Error("APP_ORIGIN doit être en https en production");
  }
  if (!/^\d{1,2}-\d{1,2}$/.test(env.openHours)) throw new Error("OPEN_HOURS attendu sous la forme 10-22");
  checked = true;
}
