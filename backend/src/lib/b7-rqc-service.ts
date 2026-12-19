// B7 QMS-013 results-quality checks: runs the rule set over one assessment's real marks and tracks every flag to an explanation.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";
import * as R from "./b7-rqc-rules.js";

export const WORK = [
  "QA_OFFICER",
  "EXAMINATION_OFFICER",
  "REGISTRAR",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "SUPER_ADMIN",
] as const;
export const READ = [...WORK, "AUDITOR", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"] as const;

export async function assessments(actor: Actor) {
  may(READ, actor, "Results checks are for quality and examination staff.");
  const rows = await prisma.assessment.findMany({
    where: { isDraft: false },
    orderBy: { scheduledAt: "desc" },
    take: 150,
    select: {
      id: true,
      title: true,
      totalMarks: true,
      type: true,
      course: { select: { title: true } },
    },
  });
  const runs = await prisma.b7ResultsCheckRun.findMany({
    where: { assessmentId: { in: rows.map((r) => r.id) } },
    orderBy: { ranAt: "desc" },
  });
  return {
    items: rows.map((r) => {
      const last = runs.find((x) => x.assessmentId === r.id);
      return {
        id: r.id,
        title: r.title,
        course: r.course.title,
        type: r.type,
        totalMarks: r.totalMarks,
        lastRun: last?.ranAt ?? null,
        lastFlags: last?.flagCount ?? null,
        lastStatus: last?.status ?? null,
      };
    }),
  };
}
export async function run(actor: Actor, assessmentId: string) {
  may(WORK, actor, "Only quality and examination staff run results checks.");
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: {
      id: true,
      title: true,
      totalMarks: true,
      passMarkPercent: true,
      requiresHumanModeration: true,
    },
  });
  if (!a) fail(404, "Assessment not found.");
  if (a.totalMarks <= 0)
    fail(409, "This assessment has no total marks, so percentages cannot be worked out.");
  const subs = await prisma.submission.findMany({
    where: { assessmentId, isDraft: false },
    select: {
      id: true,
      score: true,
      gradedAt: true,
      submittedAt: true,
      marks: { select: { markerNumber: true, score: true } },
    },
  });
  const now = new Date();
  const graded = subs.filter((s) => s.score !== null);
  const pairs = subs
    .filter(
      (s) => s.marks.some((m) => m.markerNumber === 1) && s.marks.some((m) => m.markerNumber === 2),
    )
    .map((s) => ({
      first: R.pct(s.marks.find((m) => m.markerNumber === 1)!.score, a.totalMarks),
      second: R.pct(s.marks.find((m) => m.markerNumber === 2)!.score, a.totalMarks),
    }));
  const metrics = R.compute({
    percents: graded.map((s) => R.pct(s.score!, a.totalMarks)),
    ungradedAges: subs
      .filter((s) => s.score === null)
      .map((s) => Math.floor((now.getTime() - s.submittedAt.getTime()) / 86_400_000)),
    passMark: a.passMarkPercent ?? null,
    markerPairs: pairs,
    markedBySecond: subs.filter((s) => s.marks.some((m) => m.markerNumber === 2)).length,
  });
  const flags = R.evaluate(metrics, a.requiresHumanModeration);
  const rec = await prisma.b7ResultsCheckRun.create({
    data: {
      assessmentId,
      ranById: actor.id,
      graded: metrics.graded,
      ungraded: metrics.ungraded,
      mean: metrics.mean,
      sd: metrics.sd,
      passRate: metrics.passRate,
      metrics: metrics as never,
      flagCount: flags.filter((f) => f.severity !== "info").length,
      status: flags.some((f) => f.severity !== "info") ? "open" : "cleared",
    },
  });
  if (flags.length)
    await prisma.b7ResultsFlag.createMany({
      data: flags.map((f) => ({
        runId: rec.id,
        rule: f.rule,
        severity: f.severity,
        detail: f.detail,
        status: f.severity === "info" ? "explained" : "open",
        explanation: f.severity === "info" ? "Information only." : null,
      })),
    });
  await audit(actor, "RQC_RUN", "B7ResultsCheckRun", rec.id, { assessmentId, flags: flags.length });
  if (flags.some((f) => f.severity === "high")) {
    const qa = await prisma.user.findMany({
      where: { role: "QA_OFFICER", isActive: true },
      select: { id: true },
    });
    await notify(
      qa.map((u) => u.id),
      "Results check found serious concerns",
      `${a.title}: ${flags.filter((f) => f.severity === "high").length} high-severity finding(s).`,
    );
  }
  return { runId: rec.id, metrics, flags: flags.length };
}
export async function history(actor: Actor, assessmentId: string) {
  may(READ, actor, "Results checks are for quality and examination staff.");
  const runs = await prisma.b7ResultsCheckRun.findMany({
    where: { assessmentId },
    orderBy: { ranAt: "desc" },
    take: 20,
  });
  const flags = await prisma.b7ResultsFlag.findMany({
    where: { runId: { in: runs.map((r) => r.id) } },
  });
  const who = await people([...runs.map((r) => r.ranById), ...flags.map((f) => f.resolvedById)]);
  return {
    canWork: (WORK as readonly string[]).includes(actor.role),
    runs: runs.map((r) => ({
      id: r.id,
      ranAt: r.ranAt,
      ranBy: nameOf(who, r.ranById),
      status: r.status,
      metrics: r.metrics as R.Metrics,
      flags: flags
        .filter((f) => f.runId === r.id)
        .sort(
          (a, b) => R.SEVERITY_RANK[b.severity as "info"] - R.SEVERITY_RANK[a.severity as "info"],
        )
        .map((f) => ({
          id: f.id,
          rule: f.rule,
          severity: f.severity,
          detail: f.detail,
          status: f.status,
          explanation: f.explanation,
          resolvedBy: f.resolvedById ? nameOf(who, f.resolvedById) : null,
        })),
    })),
  };
}
export async function resolve(
  actor: Actor,
  flagId: string,
  status: "explained" | "escalated",
  text: string,
) {
  may(WORK, actor, "Only quality and examination staff answer findings.");
  const f = await prisma.b7ResultsFlag.findUnique({ where: { id: flagId } });
  if (!f) fail(404, "Finding not found.");
  if (f.status !== "open") fail(409, "This finding was already answered.");
  const bad = R.explanationProblem(text, f.severity);
  if (bad) fail(400, bad);
  await prisma.b7ResultsFlag.update({
    where: { id: flagId },
    data: { status, explanation: text.trim(), resolvedById: actor.id, resolvedAt: new Date() },
  });
  const open = await prisma.b7ResultsFlag.count({ where: { runId: f.runId, status: "open" } });
  if (!open)
    await prisma.b7ResultsCheckRun.update({ where: { id: f.runId }, data: { status: "cleared" } });
  if (status === "escalated") {
    const heads = await prisma.user.findMany({
      where: { role: { in: ["PRINCIPAL", "DEPUTY_PRINCIPAL"] as never[] }, isActive: true },
      select: { id: true },
    });
    await notify(
      heads.map((u) => u.id),
      "A results finding was escalated",
      "Quality staff escalated a results check finding for a decision.",
    );
  }
  await audit(actor, "RQC_FLAG_" + status.toUpperCase(), "B7ResultsFlag", flagId, { rule: f.rule });
  return { status, runCleared: open === 0 };
}
/** Institution-wide view: open high findings across the latest run of each assessment. */
export async function summary(actor: Actor) {
  may(READ, actor, "Results checks are for quality and examination staff.");
  const runs = await prisma.b7ResultsCheckRun.findMany({ orderBy: { ranAt: "desc" }, take: 400 });
  const latest = new Map<string, (typeof runs)[number]>();
  for (const r of runs) if (!latest.has(r.assessmentId)) latest.set(r.assessmentId, r);
  const ids = [...latest.values()].map((r) => r.id);
  const flags = await prisma.b7ResultsFlag.findMany({
    where: { runId: { in: ids }, status: "open" },
  });
  const byRule = new Map<string, number>();
  for (const f of flags) byRule.set(f.rule, (byRule.get(f.rule) ?? 0) + 1);
  return {
    assessmentsChecked: latest.size,
    openFindings: flags.length,
    high: flags.filter((f) => f.severity === "high").length,
    byRule: [...byRule].map(([rule, n]) => ({ rule, n })).sort((a, b) => b.n - a.n),
  };
}
