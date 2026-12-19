// A45 AI075 — AI usage restrictions during assessments: a learner who is sitting an assessment (an open exam session inside its time limit) or is inside a policy window gets the assessment's AI policy; with no policy, AI is off while sitting.
import { prisma } from "./prisma.js";
import { assessmentDecision, stillSitting, type AssessmentPolicy } from "./a45-ai-rules.js";
import { mustViewAi, type Actor } from "./a45-ai-kit.js";

export async function sittingNow(userId: string, now = new Date()) {
  const sessions = await prisma.examSession.findMany({
    where: {
      studentUserId: userId,
      endedAt: null,
      startedAt: { gte: new Date(now.getTime() - 24 * 3_600_000) },
    },
    take: 5,
  });
  for (const s of sessions) {
    const a = await prisma.assessment.findUnique({
      where: { id: s.assessmentId },
      select: { id: true, courseId: true, durationMinutes: true },
    });
    if (
      a &&
      stillSitting({
        startedAt: s.startedAt,
        endedAt: s.endedAt,
        durationMinutes: a.durationMinutes ?? null,
        now,
      })
    )
      return { assessmentId: a.id, courseId: a.courseId };
  }
  return null;
}
export const policyOf = async (assessmentId: string): Promise<AssessmentPolicy | null> => {
  const p = await prisma.a45AiAssessmentPolicy.findUnique({ where: { assessmentId } });
  return p
    ? {
        mode: p.mode,
        allowedFeatures: (p.allowedFeatures as string[]) ?? [],
        windowStart: p.windowStart,
        windowEnd: p.windowEnd,
      }
    : null;
};
/** Gateway check. `assessmentId` may be supplied by the caller (an assessment page); otherwise the learner's open exam session decides. */
export async function decide(i: {
  userId: string;
  role: string;
  feature: string;
  assessmentId?: string | null;
  now?: Date;
}) {
  const now = i.now ?? new Date();
  if (i.role !== "STUDENT")
    return {
      allowed: true,
      rule: "not_a_learner",
      sitting: false,
      assessmentId: null as string | null,
    };
  const sit = await sittingNow(i.userId, now).catch(() => null);
  const assessmentId = i.assessmentId ?? sit?.assessmentId ?? null;
  const policy = assessmentId ? await policyOf(assessmentId).catch(() => null) : null;
  const d = assessmentDecision({
    policy,
    feature: i.feature,
    sitting: !!sit && (!i.assessmentId || sit.assessmentId === i.assessmentId),
    now,
  });
  return { ...d, sitting: !!sit, assessmentId };
}
/** Who was blocked from AI during assessments, for the exam office. */
export async function blockedLog(actor: Actor, assessmentId: string) {
  mustViewAi(actor);
  return prisma.a45AiCallLog.findMany({
    where: { assessmentId, outcome: "assessment" },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: { userId: true, feature: true, reason: true, createdAt: true },
  });
}
export async function myStatus(actor: Actor, feature: string) {
  return decide({ userId: actor.id, role: actor.role, feature });
}
