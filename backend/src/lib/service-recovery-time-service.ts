// A39 BKP011 — recovery time objectives per service. Each service has a tier (1 critical … 3) and an RTO; the register is checked against the minutes the last passing exercise for that service actually took. A service whose last exercise overran its RTO, or that was never exercised, is flagged. (RPO for the same services is in service-recovery-point-service.)
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { rtoMet, targetProblem } from "./a39-bkp-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR", "PRINCIPAL", "QA_OFFICER"];
export async function setTarget(
  actor: { id: string; role: string },
  t: {
    service: string;
    tier: number;
    rtoMinutes: number;
    rpoMinutes?: number;
    backupKind?: string;
  },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const prev = await prisma.serviceRecoveryTarget.findUnique({
    where: { service: t.service.trim() },
  });
  const rpo = t.rpoMinutes ?? prev?.rpoMinutes ?? 60;
  const bad = targetProblem({ ...t, rpoMinutes: rpo });
  if (bad) return fail(400, bad);
  const row = await prisma.serviceRecoveryTarget.upsert({
    where: { service: t.service.trim() },
    create: {
      service: t.service.trim(),
      tier: t.tier,
      rtoMinutes: t.rtoMinutes,
      rpoMinutes: rpo,
      backupKind: t.backupKind ?? "db",
      updatedById: actor.id,
    },
    update: {
      tier: t.tier,
      rtoMinutes: t.rtoMinutes,
      updatedById: actor.id,
      updatedAt: new Date(),
    },
  });
  await audit(actor.id, "DR_PROCEDURE_SAVED", "ServiceRecoveryTarget", row.id, {
    rto: t.rtoMinutes,
  });
  return row;
}
export async function report(actor: { role: string }) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const targets = await prisma.serviceRecoveryTarget.findMany({
    orderBy: [{ tier: "asc" }, { service: "asc" }],
    take: 200,
  });
  const ex = await prisma.drExercise.findMany({
    where: { status: "closed", minutesTaken: { not: null } },
    orderBy: { endedAt: "desc" },
    take: 500,
  });
  return targets.map((t) => {
    const last = ex.find((e) => e.service === t.service);
    const met = rtoMet(t.rtoMinutes, last?.minutesTaken ?? null);
    return {
      service: t.service,
      tier: t.tier,
      rtoMinutes: t.rtoMinutes,
      lastExerciseMinutes: last?.minutesTaken ?? null,
      lastExerciseAt: last?.endedAt ?? null,
      status: met === null ? "never exercised" : met ? "met" : "missed",
    };
  });
}
export const targets = async (actor: { role: string }) =>
  READ.includes(actor.role)
    ? prisma.serviceRecoveryTarget.findMany({
        orderBy: [{ tier: "asc" }, { service: "asc" }],
        take: 200,
      })
    : fail(403, "Not allowed.");
