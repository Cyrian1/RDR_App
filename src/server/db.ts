import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { env } from "./env";

// globalThis : le rechargement à chaud de Next ne doit pas rouvrir de connexions.
const g = globalThis as unknown as { __pools?: { main: pg.Pool; keys: pg.Pool } };

function pools() {
  if (!g.__pools) {
    const make = (connectionString: string) => {
      const pool = new pg.Pool({ connectionString, max: 10 });
      // Sans écouteur, une connexion inactive coupée ferait tomber le serveur.
      pool.on("error", () => console.error("connexion à la base perdue"));
      return pool;
    };
    g.__pools = { main: make(env.databaseUrl), keys: make(env.keysDatabaseUrl) };
  }
  return g.__pools;
}

export type Db = pg.Pool | pg.PoolClient;
export const db = () => pools().main;
export const keysDb = () => pools().keys;

export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await db().connect();
  try {
    await c.query("BEGIN");
    const result = await fn(c);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export async function closeDb() {
  const p = g.__pools;
  g.__pools = undefined;
  if (p) await Promise.all([p.main.end(), p.keys.end()]);
}

async function migrateOne(pool: pg.Pool, dir: string) {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT pg_advisory_xact_lock(727401)"); // deux instances peuvent démarrer ensemble
    await c.query("CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY)");
    const done = new Set((await c.query("SELECT name FROM migrations")).rows.map((r) => r.name));
    for (const f of files) {
      if (done.has(f)) continue;
      await c.query(await readFile(path.join(dir, f), "utf8"));
      await c.query("INSERT INTO migrations VALUES ($1)", [f]);
    }
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export async function migrate() {
  const root = path.join(process.cwd(), "migrations");
  await migrateOne(db(), path.join(root, "main"));
  await migrateOne(keysDb(), path.join(root, "keys"));
}
