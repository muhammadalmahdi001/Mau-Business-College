// A42 SKL020 — practice reporting. Attempts, average score, pass rate and time spent by skill, kind and activity for a course or the whole college, as a table that downloads as csv, pdf or xlsx.
import { prisma } from "./prisma.js";
import { practiceReport } from "./a42-skl-rules.js";
import { courseIdsFor } from "./analytics-report-kit.js";
import { asTableOf, mustBeRole, type Actor } from "./a42-kit.js";
import { activitiesById } from "./a42-skl-core.js";
export async function report(actor: Actor, o: { courseId?: string; from?: Date; to?: Date } = {}) {
  mustBeRole(
    actor,
    [
      "TRAINER",
      "SUPER_ADMIN",
      "PRINCIPAL",
      "PROGRAMME_COORDINATOR",
      "DEPARTMENT_HEAD",
      "QA_OFFICER",
      "AUDITOR",
    ],
    "Practice reports are for staff.",
  );
  const ids = await courseIdsFor(actor, o.courseId);
  const rows = await prisma.practiceAttempt.findMany({
    where: {
      ...(ids
        ? {
            activityId: {
              in: (
                await prisma.practiceActivity.findMany({
                  where: { courseId: { in: ids } },
                  select: { id: true },
                  take: 5000,
                })
              ).map((a) => a.id),
            },
          }
        : {}),
      ...(o.from || o.to
        ? { submittedAt: { ...(o.from ? { gte: o.from } : {}), ...(o.to ? { lte: o.to } : {}) } }
        : {}),
    },
    select: {
      studentId: true,
      activityId: true,
      finalScore: true,
      maxScore: true,
      submittedAt: true,
      durationSec: true,
    },
    take: 20_000,
  });
  const acts = await activitiesById(rows.map((r) => r.activityId));
  return practiceReport(
    rows.map((r) => ({
      studentId: r.studentId,
      activityId: r.activityId,
      skill: acts.get(r.activityId)?.skill ?? "general",
      kind: acts.get(r.activityId)?.kind ?? "",
      pct: r.maxScore ? (r.finalScore / r.maxScore) * 100 : 0,
      submittedAt: r.submittedAt,
      durationSec: r.durationSec,
    })),
  );
}
export async function asTable(actor: Actor, o: { courseId?: string } = {}) {
  const r = await report(actor, o);
  return asTableOf(
    "practice-report",
    "Practice report",
    [
      { key: "key", label: "Skill" },
      { key: "attempts", label: "Attempts" },
      { key: "avgPct", label: "Average %" },
      { key: "passRatePct", label: "Pass rate %" },
    ],
    r.bySkill as unknown as Record<string, unknown>[],
    `${r.attempts} attempts by ${r.learners} learners; average ${r.avgPct}%, ${r.avgMinutes} minutes each.`,
  );
}
