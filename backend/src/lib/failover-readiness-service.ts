// A39 BKP018 — failover checklist. Before anyone declares a failover, check() answers six questions from live records: is there an approved plan, is the newest good backup inside the RPO, is it encrypted, did a restore drill pass in the last 180 days, does every tier 1–2 dependency have a fallback, is there an approved procedure for every scenario. Each answer carries its reason; the result is audit-logged.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { failoverChecks, readiness } from "./a39-bkp-rules.js";
import { withoutFallback } from "./critical-dependency-service.js";
import { missing } from "./dr-procedure-service.js";
const READ = ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL", "QA_OFFICER"];
export async function check(actor: { id: string; role: string }, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const [plan, good, drill, noFallback, noProcedure] = await Promise.all([
    prisma.disasterRecoveryPlan.findFirst({
      where: { status: "approved" },
      orderBy: { version: "desc" },
    }),
    prisma.backupRun.findFirst({
      where: { kind: "db", status: "success", expired: false },
      orderBy: { startedAt: "desc" },
    }),
    prisma.complianceTestRecord.findFirst({
      where: { family: "dr", kind: "restore_test", passed: true },
      orderBy: { performedAt: "desc" },
    }),
    withoutFallback(),
    missing(),
  ]);
  const age = good
    ? Math.round((now.getTime() - (good.finishedAt ?? good.startedAt).getTime()) / 60_000)
    : null;
  const checks = failoverChecks(
    {
      planApproved: !!plan,
      lastGoodBackupAgeMinutes: age,
      rpoMinutes: plan?.rpoMinutes ?? 1440,
      lastDrillPassedAt: drill?.performedAt ?? null,
      dependenciesWithoutFallback: noFallback,
      missingScenarios: noProcedure,
      encryptedLatest: !!good?.encrypted,
    },
    now,
  );
  const out = { checkedAt: now, checks, ...readiness(checks) };
  await audit(actor.id, "DR_FAILOVER_CHECK", "FailoverReadiness", "check", {
    ready: out.ready,
    failing: out.failing,
  });
  return out;
}
