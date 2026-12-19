import { createRequire } from "node:module";
import { PrismaClient } from "@prisma/client";
import { withPoolParams } from "./prisma-url.js";

// KPERF-012 — bound the connection pool per instance. Prisma's default is (cpus*2+1) which, times N
// API instances, can exceed Postgres max_connections. DB_POOL_SIZE / DB_POOL_TIMEOUT_S are applied only
// when the DATABASE_URL does not already set connection_limit / pool_timeout explicitly.
// Reused across hot reloads in dev to avoid exhausting DB connections.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

const pooledUrl = withPoolParams(process.env.DATABASE_URL);
// B4: PRISMA_PG_ADAPTER=1 builds the client over the `pg` driver adapter (Prisma >= 6.16, generator
// `engineType = "client"`). It exists so the app can run where the Rust query engine cannot be downloaded
// (sandboxes behind an allowlist). Unset in normal deployments, where nothing changes.
function buildClient(): PrismaClient {
  if (process.env.PRISMA_PG_ADAPTER === "1") {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { PrismaPg } = createRequire(import.meta.url)("@prisma/adapter-pg") as {
      PrismaPg: new (cfg: { connectionString: string }) => unknown;
    };
    const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL ?? "" });
    return new (PrismaClient as unknown as new (o: unknown) => PrismaClient)({ adapter });
  }
  return new PrismaClient(
    pooledUrl && pooledUrl !== process.env.DATABASE_URL
      ? { datasources: { db: { url: pooledUrl } } }
      : undefined,
  );
}
export const prisma = globalForPrisma.prisma ?? buildClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
