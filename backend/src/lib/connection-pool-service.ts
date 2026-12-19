// A39 PERF004 — database connection pooling. Reads connection_limit and pool_timeout from DATABASE_URL (as applied by prisma-url), the number of API instances (APP_INSTANCES, default 1) and the database's max_connections, and says whether the pool is safe: not too small, not so large that all instances together can exhaust the database. live() adds the number of connections in use right now.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { parsePoolParams, poolProblems } from "./a39-perf-rules.js";
import { withPoolParams } from "./prisma-url.js";
const READ = ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"];
export async function check(actor: { role: string }) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const url = withPoolParams(process.env.DATABASE_URL) ?? process.env.DATABASE_URL,
    p = parsePoolParams(url),
    instances = Math.max(1, Number(process.env.APP_INSTANCES ?? 1) || 1);
  let maxConnections = 100,
    inUse: number | null = null;
  try {
    const [m] = await prisma.$queryRaw<{ max_connections: string }[]>`SHOW max_connections`;
    maxConnections = Number(m.max_connections) || 100;
    const [c] = await prisma.$queryRaw<
      { n: bigint }[]
    >`SELECT count(*)::bigint AS n FROM pg_stat_activity WHERE datname = current_database()`;
    inUse = Number(c.n);
  } catch {
    /* the database may not allow these views */
  }
  return {
    connectionLimit: p.connectionLimit,
    poolTimeoutSeconds: p.poolTimeoutS,
    instances,
    maxConnections,
    connectionsInUse: inUse,
    problems: poolProblems({ ...p, instances, maxConnections }),
    safe: poolProblems({ ...p, instances, maxConnections }).length === 0,
  };
}
