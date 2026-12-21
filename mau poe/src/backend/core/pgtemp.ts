import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * A throw-away PostgreSQL cluster for migration tests: its own data directory, no TCP listener (a Unix socket in the same directory),
 * removed when stopped. Binaries are found through POE_PG_BIN or /usr/lib/postgresql/<version>/bin. When this process runs as root the
 * server is run as the `postgres` user, because PostgreSQL refuses to run as root. Nothing here ever connects to an existing database.
 */
export interface TempPg {
  dir: string;
  psql(
    sql: string,
    opts?: { file?: string; db?: string },
  ): { ok: boolean; out: string; err: string };
  stop(): void;
}
export function findPgBin(): string | null {
  const env = process.env.POE_PG_BIN;
  if (env && existsSync(join(env, "initdb"))) return env;
  const root = "/usr/lib/postgresql";
  if (!existsSync(root)) return null;
  for (const v of readdirSync(root).sort().reverse()) {
    const b = join(root, v, "bin");
    if (existsSync(join(b, "initdb")) && existsSync(join(b, "pg_ctl"))) return b;
  }
  return null;
}
export function startTempPg(): TempPg {
  const bin = findPgBin();
  if (!bin) throw new Error("PostgreSQL server binaries were not found (set POE_PG_BIN)");
  const root = process.getuid?.() === 0;
  const dir = mkdtempSync(join(tmpdir(), "poe-pg-"));
  chmodSync(dir, 0o755);
  const as = (cmd: string, args: string[]) =>
    root ? (["runuser", ["-u", "postgres", "--", cmd, ...args]] as const) : ([cmd, args] as const);
  if (root) execFileSync("chown", ["postgres", dir]);
  const run = (cmd: string, args: string[], input?: string) => {
    const [c, a] = as(cmd, args);
    return spawnSync(c, a as string[], { input, encoding: "utf8", timeout: 60_000 });
  };
  const init = run(join(bin, "initdb"), [
    "-D",
    join(dir, "data"),
    "-A",
    "trust",
    "-U",
    "postgres",
    "--no-sync",
  ]);
  if (init.status !== 0) {
    rmSync(dir, { recursive: true, force: true });
    throw new Error(`initdb failed: ${init.stderr.slice(0, 200)}`);
  }
  const start = run(join(bin, "pg_ctl"), [
    "-D",
    join(dir, "data"),
    "-w",
    "-l",
    join(dir, "pg.log"),
    "-o",
    `-c listen_addresses='' -c unix_socket_directories='${dir}' -c fsync=off`,
    "start",
  ]);
  if (start.status !== 0) {
    rmSync(dir, { recursive: true, force: true });
    throw new Error(`pg_ctl start failed: ${(start.stderr || start.stdout).slice(0, 200)}`);
  }
  const psql = (sql: string, o: { file?: string; db?: string } = {}) => {
    const args = [
      "-h",
      dir,
      "-U",
      "postgres",
      "-d",
      o.db ?? "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-X",
      "-q",
      "-t",
      "-A",
    ];
    // A script file is read here and piped in on stdin: the database user (`postgres` when this process runs as root) may not be
    // allowed to read the directory the package sits in, and a path with spaces needs no quoting this way.
    const r = o.file
      ? run(join(bin, "psql"), [...args, "-f", "-"], readFileSync(o.file, "utf8"))
      : run(join(bin, "psql"), [...args, "-c", sql]);
    return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
  };
  let stopped = false;
  return {
    dir,
    psql,
    stop() {
      if (stopped) return;
      stopped = true;
      try {
        run(join(bin, "pg_ctl"), ["-D", join(dir, "data"), "-m", "immediate", "stop"]);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}
