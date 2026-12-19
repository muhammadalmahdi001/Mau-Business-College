// A38 LMS025 — disaster recovery and restoration procedures. A versioned DR plan holds the recovery time and recovery point objectives and the ordered runbook steps (each with an owner and
// an instruction). A plan needs a second person to approve it. Restore drills are recorded as compliance test evidence (family "dr", kind "restore_test") and the status shows when the next one is due.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { DR_STEPS_REQUIRED, drPlanProblems, restoreTestOverdue } from "./a38-lms-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR", "PRINCIPAL", "QA_OFFICER"];
type Step = { key: string; owner: string; instruction: string };
export async function draft(
  actor: { id: string; role: string },
  p: { rtoMinutes: number; rpoMinutes: number; steps: Step[] },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const problems = drPlanProblems(p);
  if (problems.length) return fail(400, problems.join(" "));
  const last = await prisma.disasterRecoveryPlan.findFirst({ orderBy: { version: "desc" } });
  const row = await prisma.disasterRecoveryPlan.create({
    data: {
      version: (last?.version ?? 0) + 1,
      rtoMinutes: p.rtoMinutes,
      rpoMinutes: p.rpoMinutes,
      steps: p.steps as never,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "DR_PLAN_DRAFTED", "DisasterRecoveryPlan", row.id, {
    version: row.version,
  });
  return row;
}
export async function approve(actor: { id: string; role: string }, id: string, now = new Date()) {
  if (!["SUPER_ADMIN", "PRINCIPAL"].includes(actor.role))
    return fail(403, "The principal or a super administrator approves the plan.");
  const p = await prisma.disasterRecoveryPlan.findUnique({ where: { id } });
  if (!p) return fail(404, "No such plan.");
  if (p.status === "approved") return fail(409, "Already approved.");
  if (p.createdById === actor.id) return fail(403, "A second person must approve the plan.");
  await prisma.disasterRecoveryPlan.updateMany({
    where: { status: "approved" },
    data: { status: "superseded" },
  });
  const row = await prisma.disasterRecoveryPlan.update({
    where: { id },
    data: { status: "approved", approvedById: actor.id, approvedAt: now },
  });
  await notify(
    p.createdById,
    "DR plan approved",
    `Version ${p.version} is now the plan of record.`,
  );
  await audit(actor.id, "DR_PLAN_APPROVED", "DisasterRecoveryPlan", id);
  return row;
}
export async function recordRestoreTest(
  actor: { id: string; role: string },
  t: {
    performedBy: string;
    passed: boolean;
    minutesTaken: number;
    findings: string[];
    reportRef: string;
    area?: string;
  },
  now = new Date(),
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  if (t.reportRef.trim().length < 3) return fail(400, "Give the drill report reference.");
  if (t.minutesTaken <= 0) return fail(400, "Record how long the restore took.");
  const plan = await prisma.disasterRecoveryPlan.findFirst({
    where: { status: "approved" },
    orderBy: { version: "desc" },
  });
  const withinRto = plan ? t.minutesTaken <= plan.rtoMinutes : null;
  const row = await prisma.complianceTestRecord.create({
    data: {
      family: "dr",
      kind: "restore_test",
      area: t.area ?? "database",
      standard: "Disaster recovery plan",
      performedBy: t.performedBy,
      performedAt: now,
      findings: { notes: t.findings, minutesTaken: t.minutesTaken, withinRto } as never,
      passed: t.passed && withinRto !== false,
      reportRef: t.reportRef,
      retestDue: new Date(now.getTime() + 180 * 86_400_000),
      requirementIds: [] as never,
      recordedById: actor.id,
    },
  });
  await audit(actor.id, "DR_RESTORE_TEST", "ComplianceTestRecord", row.id, {
    passed: row.passed,
    withinRto,
  });
  return { id: row.id, passed: row.passed, withinRto };
}
export async function status(actor: { role: string }, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const [plan, tests] = await Promise.all([
    prisma.disasterRecoveryPlan.findFirst({
      where: { status: "approved" },
      orderBy: { version: "desc" },
    }),
    prisma.complianceTestRecord.findMany({
      where: { family: "dr", kind: "restore_test" },
      orderBy: { performedAt: "desc" },
      take: 20,
    }),
  ]);
  const lastPass = tests.find((t) => t.passed)?.performedAt ?? null;
  return {
    plan,
    requiredSteps: DR_STEPS_REQUIRED,
    lastRestoreTest: tests[0] ?? null,
    lastPassedAt: lastPass,
    restoreTestOverdue: restoreTestOverdue(lastPass, now),
    history: tests.slice(0, 10),
  };
}
export const plans = async (actor: { role: string }) =>
  READ.includes(actor.role)
    ? prisma.disasterRecoveryPlan.findMany({ orderBy: { version: "desc" }, take: 20 })
    : fail(403, "Not allowed.");
