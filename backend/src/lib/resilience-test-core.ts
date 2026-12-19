// A35 SEC036/SEC037 shared plumbing: both are rows of ResilienceTest, each with its own service. Plan → perform → verdict → next test scheduled; "due" means no passing test within the interval.
import { prisma } from "./prisma.js";
import {
  nextDue,
  testOverdue,
  testPlanProblem,
  verdict,
  TEST_INTERVAL_DAYS,
} from "./a35-sec-rules.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";

type Actor = { id: string; role: string };
export const TEAM = ["ICT_ADMIN", "SUPER_ADMIN", "PRINCIPAL"];
export const READ = [...TEAM, "AUDITOR", "QA_OFFICER"];
export async function planTest(
  kind: string,
  actor: Actor,
  input: {
    scope: string;
    scheduledFor: Date;
    targetMinutes: number;
    dataLossMinutesTarget?: number | null;
  },
) {
  if (!TEAM.includes(actor.role)) fail(403, "Only the ICT office can plan this test.");
  const bad = testPlanProblem(
    kind,
    input.scope,
    input.targetMinutes,
    input.scheduledFor,
    new Date(),
  );
  if (bad) fail(400, bad);
  const open = await prisma.resilienceTest.count({
    where: { kind, status: "scheduled", scope: input.scope.trim() },
  });
  if (open) fail(409, "A test for this scope is already scheduled.");
  const row = await prisma.resilienceTest.create({
    data: {
      kind,
      scope: input.scope.trim(),
      scheduledFor: input.scheduledFor,
      targetMinutes: input.targetMinutes,
      dataLossMinutesTarget: input.dataLossMinutesTarget ?? null,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "RESILIENCE_TEST_PLANNED", "ResilienceTest", row.id, { kind });
  return row;
}
export async function recordResult(
  kind: string,
  actor: Actor,
  id: string,
  r: {
    actualMinutes: number;
    dataLossMinutesActual?: number | null;
    checksumVerified?: boolean | null;
    findings?: string | null;
  },
) {
  if (!TEAM.includes(actor.role)) fail(403, "Only the ICT office can record a result.");
  const t = await prisma.resilienceTest.findUnique({ where: { id } });
  if (!t || t.kind !== kind) return fail(404, "Test not found.");
  if (t.status !== "scheduled") fail(409, "A result is already recorded.");
  if (!Number.isInteger(r.actualMinutes) || r.actualMinutes < 0)
    fail(400, "Give the time it took, in whole minutes.");
  const v = verdict(kind, {
    targetMinutes: t.targetMinutes,
    actualMinutes: r.actualMinutes,
    dataLossTarget: t.dataLossMinutesTarget,
    dataLossActual: r.dataLossMinutesActual,
    checksumVerified: r.checksumVerified,
  });
  if (v.result !== "pass" && (r.findings ?? "").trim().length < 20)
    fail(
      400,
      `The test ${v.result === "fail" ? "failed" : "only partly passed"} (${v.reasons.join(" ")}). Write what you found (at least 20 characters).`,
    );
  const now = new Date();
  const done = await prisma.resilienceTest.updateMany({
    where: { id, status: "scheduled" },
    data: {
      status: "done",
      performedAt: now,
      performedById: actor.id,
      actualMinutes: r.actualMinutes,
      dataLossMinutesActual: r.dataLossMinutesActual ?? null,
      checksumVerified: r.checksumVerified ?? null,
      result: v.result,
      findings: r.findings?.trim() || null,
      nextDueAt: nextDue(kind, now, v.result),
    },
  });
  if (!done.count) fail(409, "A result is already recorded.");
  if (v.result !== "pass")
    for (const u of await activeUsersWithRole("ICT_ADMIN", 10))
      await notify(
        u,
        `${kind === "restore" ? "Backup restore" : "Disaster recovery"} test ${v.result}`,
        `${t.scope}: ${v.reasons.join(" ")} A repeat test is due within 30 days.`,
      );
  await audit(actor.id, "RESILIENCE_TEST_RECORDED", "ResilienceTest", id, {
    kind,
    result: v.result,
  });
  return { id, result: v.result, reasons: v.reasons, nextDueAt: nextDue(kind, now, v.result) };
}
export async function testHistory(kind: string, actor: Actor) {
  if (!READ.includes(actor.role)) fail(403, "You can't read test results.");
  return prisma.resilienceTest.findMany({
    where: { kind },
    orderBy: { scheduledFor: "desc" },
    take: 100,
  });
}
export async function dueReport(kind: string, actor: Actor) {
  if (!READ.includes(actor.role)) fail(403, "You can't read this.");
  const now = new Date();
  const lastPass = await prisma.resilienceTest.findFirst({
    where: { kind, result: "pass" },
    orderBy: { performedAt: "desc" },
    select: { performedAt: true },
  });
  const scheduled = await prisma.resilienceTest.findMany({
    where: { kind, status: "scheduled" },
    orderBy: { scheduledFor: "asc" },
    take: 20,
  });
  return {
    intervalDays: TEST_INTERVAL_DAYS[kind],
    lastPassingTestAt: lastPass?.performedAt ?? null,
    overdue: testOverdue(lastPass?.performedAt ?? null, kind, now),
    scheduled,
    scheduledPastDue: scheduled.filter((s) => s.scheduledFor < now).length,
  };
}
