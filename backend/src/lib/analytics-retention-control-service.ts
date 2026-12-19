// A41 ANA044 — analytics retention controls. Administrators see and change how long each analytics data set is kept (lesson views, material downloads, search queries, search health checks, quality runs), within a minimum for each. A dry run lists how many rows are past their cut-off; a real run deletes them in batches, never touches rows covered by a legal hold on that data class, and records the run.
import { prisma } from "./prisma.js";
import {
  RETENTION_MIN,
  RETENTION_SETS,
  cutoffs,
  retentionPolicy,
  retentionProblem,
} from "./a41-ana-rules.js";
import { ADMIN_ONLY } from "./analytics-report-kit.js";
import { fail, mustBeRole, type Actor } from "./a41-kit.js";
import { append } from "./deployment-audit-record-service.js";
const KEY = "analytics.retention";
export async function current() {
  const row = await prisma.systemSetting.findUnique({ where: { key: KEY } });
  return retentionPolicy((row?.value as Record<string, unknown>) ?? {});
}
export async function view(actor: Actor) {
  mustBeRole(actor, [...ADMIN_ONLY, "AUDITOR", "PRINCIPAL"]);
  return { policy: await current(), minimumDays: RETENTION_MIN, sets: RETENTION_SETS };
}
export async function setPolicy(actor: Actor, changes: Record<string, number>) {
  mustBeRole(actor, ADMIN_ONLY, "Only administrators change retention.");
  const unknown = Object.keys(changes).filter(
    (k) => !(RETENTION_SETS as readonly string[]).includes(k),
  );
  if (unknown.length) return fail(400, `Unknown data set: ${unknown.join(", ")}.`);
  const next = { ...(await current()), ...changes },
    bad = retentionProblem(next);
  if (bad) return fail(400, bad);
  await prisma.systemSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value: next, updatedById: actor.id },
    update: { value: next, updatedById: actor.id },
  });
  await append(actor.id, "ANALYTICS_RETENTION_CHANGED", { detail: { changes } });
  return { policy: next };
}
async function held() {
  return (
    (await prisma.legalHold.count({
      where: { releasedAt: null, recordClass: { in: ["analytics", "lesson_views", "all"] } },
    })) > 0
  );
}
const where = (set: string, cut: Date) =>
  (
    ({
      lesson_views: () => prisma.lessonView.count({ where: { viewedAt: { lt: cut } } }),
      material_downloads: () =>
        prisma.materialDownload.count({ where: { downloadedAt: { lt: cut } } }),
      search_queries: () => prisma.searchQueryLog.count({ where: { createdAt: { lt: cut } } }),
      search_health: () => prisma.searchHealthCheck.count({ where: { checkedAt: { lt: cut } } }),
      quality_runs: () => prisma.dataQualityRun.count({ where: { createdAt: { lt: cut } } }),
    }) as Record<string, () => Promise<number>>
  )[set]();
const remove = (set: string, cut: Date) =>
  (
    ({
      lesson_views: () => prisma.lessonView.deleteMany({ where: { viewedAt: { lt: cut } } }),
      material_downloads: () =>
        prisma.materialDownload.deleteMany({ where: { downloadedAt: { lt: cut } } }),
      search_queries: () => prisma.searchQueryLog.deleteMany({ where: { createdAt: { lt: cut } } }),
      search_health: () =>
        prisma.searchHealthCheck.deleteMany({ where: { checkedAt: { lt: cut } } }),
      quality_runs: () => prisma.dataQualityRun.deleteMany({ where: { createdAt: { lt: cut } } }),
    }) as Record<string, () => Promise<{ count: number }>>
  )[set]();
export async function run(actor: Actor, o: { dryRun?: boolean } = {}, now = new Date()) {
  mustBeRole(actor, ADMIN_ONLY, "Only administrators run retention.");
  const dryRun = o.dryRun !== false,
    policy = await current(),
    cut = cutoffs(policy, now),
    onHold = await held();
  if (!dryRun && onHold)
    return fail(409, "A legal hold covers analytics data. Release the hold before deleting.");
  const removed: Record<string, number> = {};
  for (const s of RETENTION_SETS)
    removed[s] = dryRun ? await where(s, cut[s]) : (await remove(s, cut[s])).count;
  const row = await prisma.analyticsRetentionRun.create({
    data: {
      policy,
      cutoffs: Object.fromEntries(RETENTION_SETS.map((s) => [s, cut[s].toISOString()])),
      removed,
      dryRun,
      actorId: actor.id,
    },
  });
  if (!dryRun) await append(actor.id, "ANALYTICS_RETENTION_RUN", { detail: { removed } });
  return {
    id: row.id,
    dryRun,
    legalHold: onHold,
    policy,
    cutoffs: Object.fromEntries(RETENTION_SETS.map((s) => [s, cut[s]])),
    removed,
  };
}
export async function history(actor: Actor) {
  mustBeRole(actor, [...ADMIN_ONLY, "AUDITOR", "PRINCIPAL"]);
  return prisma.analyticsRetentionRun.findMany({ orderBy: { createdAt: "desc" }, take: 30 });
}
