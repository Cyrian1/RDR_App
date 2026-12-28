import { defineConfig, devices } from "@playwright/test";

const databaseUrl = process.env.E2E_DATABASE_URL ?? "postgres://postgres@localhost:5432/rdr_e2e";
const keysUrl = process.env.E2E_KEYS_DATABASE_URL ?? "postgres://postgres@localhost:5432/rdr_e2e_keys";
const env = {
  DATABASE_URL: databaseUrl, KEYS_DATABASE_URL: keysUrl, MASTER_KEY: Buffer.alloc(32, 9).toString("base64"),
  APP_ORIGIN: "http://localhost:3100", PORT: "3100", OPEN_HOURS: "0-24", EXIT_URL: "http://localhost:3100/icon.svg",
};
Object.assign(process.env, env); // la préparation des comptes écrit dans la même base

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/setup.ts",
  timeout: 45_000,
  fullyParallel: true,
  workers: 2,
  use: { actionTimeout: 8_000, baseURL: env.APP_ORIGIN, locale: "fr-FR", timezoneId: "Europe/Paris", screenshot: "only-on-failure" },
  projects: [
    { name: "pc", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: { command: "npm start", url: env.APP_ORIGIN, env, reuseExistingServer: false },
});
