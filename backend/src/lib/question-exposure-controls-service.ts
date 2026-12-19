// A45 INT023 — question exposure controls: each showing of a question to a learner is counted; when a question has been shown more often than its limit in the window it is flagged and, on request, retired from live use so leaked questions are replaced; near-limit questions are listed for the question-bank owners.
import { prisma } from "./prisma.js";
import { exposureProblem, countInWindow, exposureStatus } from "./a45-int-rules.js";
import { fail, audit, bounded, mustBeRole, type Actor } from "./a45-int-kit.js";

const OWNERS = [
  "SUPER_ADMIN",
  "EXAMINATION_OFFICER",
  "QA_OFFICER",
  "TRAINER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
] as const;
export async function setPolicy(
  actor: Actor,
  questionId: string,
  i: { maxExposures: number; windowDays: number },
) {
  mustBeRole(actor, OWNERS, "Only question-bank owners set exposure limits.");
  const bad = exposureProblem(i);
  if (bad) fail(400, bad);
  if (!(await prisma.question.findUnique({ where: { id: questionId }, select: { id: true } })))
    return fail(404, "Question not found.");
  const row = await prisma.a45IntExposurePolicy.upsert({
    where: { questionId },
    create: { questionId, ...i, updatedById: actor.id },
    update: { ...i, updatedById: actor.id, updatedAt: new Date() },
  });
  await audit(actor.id, "int.exposure.policy", "A45IntExposurePolicy", row.id, { questionId });
  return row;
}
/** Records that a question was shown. Fire-and-forget safe: it never throws. */
export async function record(questionIds: string[], userId: string, assessmentId: string | null) {
  try {
    if (questionIds.length)
      await prisma.a45IntExposureLog.createMany({
        data: questionIds.slice(0, 500).map((questionId) => ({ questionId, userId, assessmentId })),
      });
  } catch {
    /* counting must not stop an attempt */
  }
}
export async function statusOf(questionId: string, now = new Date()) {
  const [p, logs] = await Promise.all([
    prisma.a45IntExposurePolicy.findUnique({ where: { questionId } }),
    prisma.a45IntExposureLog.findMany({
      where: { questionId },
      select: { createdAt: true },
      take: 100_000,
    }),
  ]);
  const max = p?.maxExposures ?? 200,
    win = p?.windowDays ?? 365;
  const n = countInWindow(
    logs.map((l) => l.createdAt),
    now,
    win,
  );
  return {
    questionId,
    exposures: n,
    max,
    windowDays: win,
    status: exposureStatus(n, max, !!p?.retiredAt),
  };
}
/** Of these ids, the ones still fit for live use (not retired). */
export async function servable(questionIds: string[]) {
  const retired = new Set(
    (
      await prisma.a45IntExposurePolicy.findMany({
        where: { questionId: { in: questionIds }, retiredAt: { not: null } },
        select: { questionId: true },
      })
    ).map((r) => r.questionId),
  );
  return questionIds.filter((q) => !retired.has(q));
}
export async function retire(actor: Actor, questionId: string, restore = false) {
  mustBeRole(actor, OWNERS, "Only question-bank owners retire questions.");
  const row = await prisma.a45IntExposurePolicy.upsert({
    where: { questionId },
    create: { questionId, retiredAt: restore ? null : new Date(), updatedById: actor.id },
    update: {
      retiredAt: restore ? null : new Date(),
      updatedById: actor.id,
      updatedAt: new Date(),
    },
  });
  await audit(
    actor.id,
    restore ? "int.exposure.restore" : "int.exposure.retire",
    "A45IntExposurePolicy",
    row.id,
    { questionId },
  );
  return row;
}
export async function overexposed(actor: Actor, limit = 100, now = new Date()) {
  mustBeRole(actor, OWNERS, "Only question-bank owners see exposure reports.");
  const groups = await prisma.a45IntExposureLog.groupBy({
    by: ["questionId"],
    _count: { _all: true },
    orderBy: { _count: { questionId: "desc" } },
    take: 500,
  });
  const pols = new Map(
    (
      await prisma.a45IntExposurePolicy.findMany({
        where: { questionId: { in: groups.map((g) => g.questionId) } },
      })
    ).map((p) => [p.questionId, p]),
  );
  const out = [];
  for (const g of groups) {
    const p = pols.get(g.questionId);
    const st = exposureStatus(g._count._all, p?.maxExposures ?? 200, !!p?.retiredAt);
    if (st === "near_limit" || st === "retire")
      out.push({
        questionId: g.questionId,
        exposures: g._count._all,
        max: p?.maxExposures ?? 200,
        status: st,
      });
  }
  void now;
  return out.slice(0, bounded(limit, 100, 1, 500));
}
