// A41 REL007 — database migration deployment. Reads the migration folders shipped with this build and the `_prisma_migrations` table of the connected database, lists what is pending, scans each pending migration's SQL for statements that change or remove existing data (DROP TABLE/COLUMN, TRUNCATE, DELETE FROM, type changes, NOT NULL without default, renames) and records a run. A dry run only reports; a real run requires the destructive ones to be acknowledged by name and then calls `prisma migrate deploy`.
import { prisma } from "./prisma.js";
import { destructiveStatements, pendingMigrations } from "./a41-rel-rules.js";
import { fail, type Actor } from "./a41-kit.js";
import { mustManage, mustRead } from "./release-kit.js";
import { append } from "./deployment-audit-record-service.js";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { execFile } from "node:child_process";
const dir = () => process.env.MIGRATIONS_DIR ?? join(process.cwd(), "prisma", "migrations");
export const onDisk = (d = dir()) =>
  existsSync(d)
    ? readdirSync(d, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
    : [];
export const sqlOf = (name: string, d = dir()) => {
  const f = join(d, name, "migration.sql");
  return existsSync(f) ? readFileSync(f, "utf8") : "";
};
export async function applied() {
  const rows = await prisma.$queryRaw<
    { migration_name: string; finished_at: Date | null }[]
  >`SELECT migration_name, finished_at FROM "_prisma_migrations" ORDER BY migration_name`;
  return rows.filter((r) => r.finished_at).map((r) => r.migration_name);
}
export async function plan(actor: Actor) {
  mustRead(actor);
  const [disk, done] = [onDisk(), await applied()],
    pending = pendingMigrations(disk, done);
  return {
    onDisk: disk.length,
    applied: done.length,
    pending: pending.map((name) => ({ name, destructive: destructiveStatements(sqlOf(name)) })),
    unknownInDatabase: done.filter((d) => !disk.includes(d)),
  };
}
export const destructivePending = async () => {
  const disk = onDisk(),
    pending = pendingMigrations(disk, await applied());
  return pending.filter((n) => destructiveStatements(sqlOf(n)).length).length;
};
export async function run(
  actor: Actor,
  o: { environment: string; releaseId?: string; dryRun?: boolean; acknowledge?: string[] },
) {
  mustManage(actor);
  const p = await plan(actor),
    dry = o.dryRun !== false,
    risky = p.pending.filter((m) => m.destructive.length).map((m) => m.name),
    unack = risky.filter((n) => !(o.acknowledge ?? []).includes(n));
  if (!dry && unack.length)
    return fail(
      409,
      `Acknowledge these destructive migrations by name first: ${unack.join(", ")}.`,
    );
  if (!dry && !p.pending.length) return fail(409, "Nothing is pending.");
  const run = await prisma.migrationDeploymentRun.create({
    data: {
      environment: o.environment,
      releaseId: o.releaseId ?? null,
      pendingNames: p.pending.map((m) => m.name),
      appliedNames: [],
      status: dry ? "dry_run" : "running",
      dryRun: dry,
      startedById: actor.id,
    },
  });
  if (dry) {
    await prisma.migrationDeploymentRun.update({
      where: { id: run.id },
      data: { finishedAt: new Date() },
    });
    await append(actor.id, "MIGRATION_DRY_RUN", {
      environment: o.environment,
      releaseId: o.releaseId,
      detail: { pending: p.pending.length, destructive: risky },
    });
    return { runId: run.id, dryRun: true, pending: p.pending, destructiveToAcknowledge: risky };
  }
  const out = await new Promise<{ ok: boolean; text: string }>((res) =>
    execFile(
      "npx",
      ["prisma", "migrate", "deploy"],
      { cwd: process.cwd(), timeout: 300_000 },
      (e, so, se) => res({ ok: !e, text: `${so}\n${se}`.slice(-1500) }),
    ),
  );
  const now = out.ok ? await applied() : [],
    appliedNow = p.pending.map((m) => m.name).filter((n) => now.includes(n));
  await prisma.migrationDeploymentRun.update({
    where: { id: run.id },
    data: {
      status: out.ok ? "succeeded" : "failed",
      appliedNames: appliedNow,
      error: out.ok ? null : out.text,
      finishedAt: new Date(),
    },
  });
  await append(actor.id, out.ok ? "MIGRATION_APPLIED" : "MIGRATION_FAILED", {
    environment: o.environment,
    releaseId: o.releaseId,
    detail: { applied: appliedNow.length, destructive: risky },
  });
  return {
    runId: run.id,
    dryRun: false,
    ok: out.ok,
    applied: appliedNow,
    output: out.ok ? undefined : out.text,
  };
}
export async function history(actor: Actor) {
  mustRead(actor);
  return prisma.migrationDeploymentRun.findMany({ orderBy: { startedAt: "desc" }, take: 30 });
}
