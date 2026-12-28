import { closeDb, migrate } from "../src/server/db";
try { process.loadEnvFile(); } catch { /* variables fournies par l'hébergeur */ }
await migrate();
await closeDb();
console.log("Bases à jour.");
