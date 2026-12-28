/**
 * npm run staff admin  <e-mail> "<Prénom Nom>"   crée un administrateur
 * npm run staff reset  <e-mail>                  mot de passe ou téléphone perdu
 * Le mot de passe est généré et affiché une seule fois.
 */
import { randomBytes } from "node:crypto";
import { closeDb, migrate } from "../src/server/db";
import { createAdmin, resetAccess } from "../src/server/staff";

try { process.loadEnvFile(); } catch { /* variables fournies par l'hébergeur */ }
const [action, email, name] = process.argv.slice(2);
const password = randomBytes(15).toString("base64url");

if (action === "admin" && email && name) { await migrate(); await createAdmin(email, name, password); }
else if (action === "reset" && email) await resetAccess(email, password);
else { console.error('Usage : npm run staff admin <e-mail> "<Prénom Nom>" | npm run staff reset <e-mail>'); process.exit(1); }
console.log(`Mot de passe de ${email} : ${password}`);
await closeDb();
