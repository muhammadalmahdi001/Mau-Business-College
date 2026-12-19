// A36 SEC059 — recovery-point and recovery-time objectives. For each system the college states how much data it can lose (RPO) and how long it can be down (RTO), within the limits of its tier; a senior person approves. The status check compares each objective with the age of the newest recorded backup (for RPO) and the duration of the last passing restore/disaster-recovery test (for RTO) and says meets / misses / unproven, with the reason.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { OBJECTIVE_TIERS, objectiveProblem, objectiveStatus } from "./a36-sec-rules.js";
import { latestAgeMinutes } from "./backup-protection-service.js";
const WRITE = ["SUPER_ADMIN", "ICT_ADMIN"];
const APPROVE = ["SUPER_ADMIN", "PRINCIPAL"];
const READ = [...WRITE, ...APPROVE, "AUDITOR"];
export async function setObjective(
  actor: { id: string; role: string },
  o: { systemName: string; tier: string; rpoMinutes: number; rtoMinutes: number },
  now = new Date(),
) {
  if (!WRITE.includes(actor.role)) return fail(403, "Only the ICT office can propose objectives.");
  const bad = objectiveProblem(o);
  if (bad) return fail(400, bad);
  const row = await prisma.recoveryObjective.upsert({
    where: { systemName: o.systemName.trim() },
    create: { ...o, systemName: o.systemName.trim(), ownerId: actor.id },
    update: {
      tier: o.tier,
      rpoMinutes: o.rpoMinutes,
      rtoMinutes: o.rtoMinutes,
      approvedById: null,
      approvedAt: null,
      updatedAt: now,
    },
  });
  await audit(actor.id, "RECOVERY_OBJECTIVE_SET", "RecoveryObjective", row.id, o);
  return row;
}
export async function approve(actor: { id: string; role: string }, id: string, now = new Date()) {
  if (!APPROVE.includes(actor.role))
    return fail(403, "Only the principal or a super admin can approve.");
  const o = await prisma.recoveryObjective.findUnique({ where: { id } });
  if (!o) return fail(404, "Objective not found.");
  if (o.ownerId === actor.id) return fail(403, "Someone other than the proposer must approve.");
  const row = await prisma.recoveryObjective.update({
    where: { id },
    data: { approvedById: actor.id, approvedAt: now },
  });
  await audit(actor.id, "RECOVERY_OBJECTIVE_APPROVED", "RecoveryObjective", id);
  return row;
}
export async function status(actor: { role: string }, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const [objs, age, tests] = await Promise.all([
    prisma.recoveryObjective.findMany({ orderBy: { systemName: "asc" }, take: 100 }),
    latestAgeMinutes(now),
    prisma.resilienceTest.findMany({
      where: { status: "done", result: "pass", actualMinutes: { not: null } },
      orderBy: { performedAt: "desc" },
      take: 20,
    }),
  ]);
  const restore = tests[0]?.actualMinutes ?? null;
  return {
    tiers: OBJECTIVE_TIERS,
    objectives: objs.map((o) => ({
      ...o,
      approved: !!o.approvedAt,
      ...objectiveStatus(o, { backupAgeMinutes: age, restoreMinutes: restore }),
    })),
    measured: { newestBackupAgeMinutes: age, lastPassingRestoreMinutes: restore },
  };
}
