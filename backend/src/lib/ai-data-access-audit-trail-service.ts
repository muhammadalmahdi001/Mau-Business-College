// A45 AI094 — AI data-access audit trail: whenever an AI feature reads a record on someone's behalf (a learner's grades, attendance, a course's content) it is logged with who asked, whose data it was, which kind of resource and why; auditors can search it, and a learner can see what the AI read about them.
import { prisma } from "./prisma.js";
import { dataAccessProblem, accessSummary, RESOURCE_KINDS } from "./a45-ai-rules.js";
import { fail, mustViewAi, bounded, type Actor } from "./a45-ai-kit.js";

export type AccessIn = {
  userId: string;
  role: string;
  subjectUserId?: string | null;
  feature: string;
  resourceKind: string;
  resourceId?: string | null;
  purpose: string;
  courseId?: string | null;
  callLogId?: string | null;
};
export async function record(e: AccessIn) {
  const bad = dataAccessProblem(e);
  if (bad) fail(400, bad);
  return prisma.a45AiDataAccess.create({
    data: {
      userId: e.userId,
      role: e.role,
      subjectUserId: e.subjectUserId ?? null,
      feature: e.feature,
      resourceKind: e.resourceKind,
      resourceId: e.resourceId ?? null,
      purpose: e.purpose.slice(0, 200),
      courseId: e.courseId ?? null,
      callLogId: e.callLogId ?? null,
    },
  });
}
/** Several reads from one call, written together; never throws. */
export async function recordMany(rows: AccessIn[]) {
  try {
    const ok = rows.filter((r) => !dataAccessProblem(r));
    if (!ok.length) return 0;
    return (
      await prisma.a45AiDataAccess.createMany({
        data: ok.map((e) => ({
          userId: e.userId,
          role: e.role,
          subjectUserId: e.subjectUserId ?? null,
          feature: e.feature,
          resourceKind: e.resourceKind,
          resourceId: e.resourceId ?? null,
          purpose: e.purpose.slice(0, 200),
          courseId: e.courseId ?? null,
          callLogId: e.callLogId ?? null,
        })),
      })
    ).count;
  } catch {
    return 0;
  }
}
export async function search(
  actor: Actor,
  f: {
    userId?: string;
    subjectUserId?: string;
    resourceKind?: string;
    feature?: string;
    days?: number;
    limit?: number;
  },
  now = new Date(),
) {
  mustViewAi(actor);
  if (f.resourceKind && !(RESOURCE_KINDS as readonly string[]).includes(f.resourceKind))
    fail(400, `Kind must be one of ${RESOURCE_KINDS.join(", ")}.`);
  return prisma.a45AiDataAccess.findMany({
    where: {
      createdAt: { gte: new Date(now.getTime() - bounded(f.days, 30, 1, 366) * 86_400_000) },
      ...(f.userId ? { userId: f.userId } : {}),
      ...(f.subjectUserId ? { subjectUserId: f.subjectUserId } : {}),
      ...(f.resourceKind ? { resourceKind: f.resourceKind } : {}),
      ...(f.feature ? { feature: f.feature } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: bounded(f.limit, 100, 1, 1000),
  });
}
export async function summary(actor: Actor, days = 30, now = new Date()) {
  mustViewAi(actor);
  return accessSummary(
    await prisma.a45AiDataAccess.findMany({
      where: {
        createdAt: { gte: new Date(now.getTime() - bounded(days, 30, 1, 366) * 86_400_000) },
      },
      select: { userId: true, subjectUserId: true, resourceKind: true },
      take: 50_000,
    }),
  );
}
/** What the AI has read about me. Shows the kind, feature and purpose, not other people's identities. */
export async function aboutMe(actor: Actor, days = 90, now = new Date()) {
  const rows = await prisma.a45AiDataAccess.findMany({
    where: {
      subjectUserId: actor.id,
      createdAt: { gte: new Date(now.getTime() - bounded(days, 90, 1, 366) * 86_400_000) },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { feature: true, resourceKind: true, purpose: true, createdAt: true, userId: true },
  });
  return rows.map((r) => ({
    at: r.createdAt,
    feature: r.feature,
    resourceKind: r.resourceKind,
    purpose: r.purpose,
    askedByMe: r.userId === actor.id,
  }));
}
