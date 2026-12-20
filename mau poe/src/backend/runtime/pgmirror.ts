import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

/**
 * Durable copy of the data directory in PostgreSQL, for hosts whose disk is wiped on every restart (Render's free web service).
 * The store is snapshot.json + journal.log; both are copied in ONE transaction (read in the same synchronous turn, so they are
 * consistent), whenever they change. On boot an empty data directory is refilled from the database. Set POE_PG_URL to switch it on.
 * Evidence files (blobs/) are not copied: use POE_STORAGE=b2 or a persistent disk for those.
 */
const FILES = ["snapshot.json", "journal.log"] as const;
export const mirrorUrl = () => (process.env.POE_PG_URL ?? "").trim();
const schema = () => (process.env.POE_PG_SCHEMA ?? "poe").replace(/[^a-z0-9_]/gi, "") || "poe";

function pool() {
  const url = mirrorUrl();
  const u = new URL(url);
  const ca = process.env.POE_PG_CA_B64 ? Buffer.from(process.env.POE_PG_CA_B64, "base64").toString("utf8") : undefined;
  const local = ["localhost", "127.0.0.1", "::1"].includes(u.hostname);
  u.searchParams.delete("sslmode");
  return new pg.Pool({
    connectionString: u.toString(),
    max: 2,
    connectionTimeoutMillis: 10_000,
    ssl: local ? false : ca ? { ca } : { rejectUnauthorized: process.env.POE_PG_TLS_VERIFY === "1" },
  });
}

async function ensure(p: pg.Pool) {
  await p.query(
    `CREATE TABLE IF NOT EXISTS ${schema()}.poe_mirror (name text PRIMARY KEY, data bytea NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`,
  );
}

/** Refills an empty data directory from the database. Returns what was restored. */
export async function restoreFromMirror(dataDir: string): Promise<string> {
  if (!mirrorUrl()) return "mirror off";
  const have = FILES.some((f) => existsSync(join(dataDir, f)) && statSync(join(dataDir, f)).size > 0);
  if (have) return "local data present";
  const p = pool();
  try {
    await ensure(p);
    const r = await p.query<{ name: string; data: Buffer }>(`SELECT name, data FROM ${schema()}.poe_mirror WHERE name = ANY($1)`, [[...FILES]]);
    if (!r.rows.length) return "database empty (first start)";
    mkdirSync(dataDir, { recursive: true });
    for (const row of r.rows) {
      const f = join(dataDir, row.name);
      writeFileSync(f + ".tmp", row.data);
      renameSync(f + ".tmp", f);
    }
    return `restored ${r.rows.map((x) => `${x.name} (${x.data.length} bytes)`).join(", ")}`;
  } finally {
    await p.end();
  }
}

export interface Mirror {
  flush(): Promise<boolean>;
  stop(): Promise<void>;
}
/** Copies the data files to the database every few seconds when they changed, and once more on stop(). */
export function startMirror(dataDir: string, log: (m: string) => void = console.log): Mirror | null {
  if (!mirrorUrl()) return null;
  const p = pool();
  let ready = false;
  let last = "";
  let busy = false;
  const every = Math.max(2, Number(process.env.POE_PG_SYNC_SECONDS ?? 10)) * 1000;
  const flush = async (): Promise<boolean> => {
    if (busy) return false;
    busy = true;
    try {
      const files = FILES.map((f) => {
        const path = join(dataDir, f);
        return { name: f, data: existsSync(path) ? readFileSync(path) : Buffer.alloc(0) };
      });
      const sig = files.map((f) => `${f.name}:${f.data.length}:${f.data.subarray(-64).toString("base64")}`).join("|");
      if (sig === last) return true;
      if (!ready) {
        await ensure(p);
        ready = true;
      }
      const c = await p.connect();
      try {
        await c.query("BEGIN");
        for (const f of files)
          await c.query(
            `INSERT INTO ${schema()}.poe_mirror (name, data, updated_at) VALUES ($1, $2, now()) ON CONFLICT (name) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
            [f.name, f.data],
          );
        await c.query("COMMIT");
      } catch (e) {
        await c.query("ROLLBACK").catch(() => undefined);
        throw e;
      } finally {
        c.release();
      }
      last = sig;
      return true;
    } catch (e: any) {
      log(JSON.stringify({ level: "warn", msg: "database mirror failed; will retry", error: String(e?.message ?? e).slice(0, 200) }));
      return false;
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => void flush(), every);
  timer.unref();
  return {
    flush,
    async stop() {
      clearInterval(timer);
      for (let i = 0; i < 20 && busy; i++) await new Promise((r) => setTimeout(r, 100));
      await flush();
      await p.end().catch(() => undefined);
    },
  };
}
