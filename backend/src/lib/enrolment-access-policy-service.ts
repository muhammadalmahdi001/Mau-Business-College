// A32 ENR027 (institution-approved access policy), ENR029 (access decision log), ENR028 (explanations) —
// the one place that decides whether a student may open a course. course-access.ts calls decideCourseAccess().
import { activeTemporaryAccess } from "./temporary-access-service.js"; // A33 ENR016
import { prisma } from "./prisma.js";
import {
  DEFAULT_POLICY,
  decideAccess,
  normalisePolicy,
  type AccessPolicy,
} from "./enrolment-ops-rules.js";

const POLICY_KEY = "enrolment.accessPolicy";
const TTL_MS = 30_000;
let policyCache: { at: number; value: AccessPolicy } | null = null;
const recentLog = new Map<string, number>();
export function invalidateAccessCache() {
  policyCache = null;
}

export async function getPolicy(): Promise<AccessPolicy> {
  if (policyCache && Date.now() - policyCache.at < TTL_MS) return policyCache.value;
  const row = await prisma.systemSetting
    .findUnique({ where: { key: POLICY_KEY } })
    .catch(() => null);
  const value = row ? normalisePolicy(row.value) : DEFAULT_POLICY;
  policyCache = { at: Date.now(), value };
  return value;
}
export async function savePolicy(input: unknown, actorId: string) {
  const value = normalisePolicy(input);
  await prisma.systemSetting.upsert({
    where: { key: POLICY_KEY },
    create: { key: POLICY_KEY, value: value as object, updatedById: actorId },
    update: { value: value as object, updatedById: actorId },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ENROLMENT_ACCESS_POLICY_CHANGED",
      entityType: "SystemSetting",
      entityId: POLICY_KEY,
      metadata: value as object,
    },
  });
  invalidateAccessCache();
  return value;
}

export type CourseAccess = {
  allowed: boolean;
  reasonCode: string;
  studentMessage: string | null;
  enrollmentId: string | null;
};

/** The student's access to a course, with the reason. Denials are logged (once per user/course/reason every 5 minutes). */
export async function decideCourseAccess(
  userId: string,
  courseId: string,
  opts: { log?: boolean } = {},
): Promise<CourseAccess> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { unitId: true },
  });
  const student = course
    ? await prisma.student.findUnique({ where: { userId }, select: { id: true } })
    : null;
  const temp = course ? await activeTemporaryAccess(userId, courseId) : null; // A33 ENR016
  if (!course || !student)
    return temp
      ? { allowed: true, reasonCode: `temp_${temp.kind}`, studentMessage: null, enrollmentId: null }
      : { allowed: false, reasonCode: "not_enrolled", studentMessage: null, enrollmentId: null };
  const rows = await prisma.enrollment.findMany({
    where: { studentId: student.id, unitId: course.unitId },
    orderBy: { createdAt: "desc" },
    select: { id: true, status: true },
    take: 10,
  });
  const live = rows.find((r) => r.status !== "withdrawn") ?? rows[0];
  if (!live)
    return temp
      ? { allowed: true, reasonCode: `temp_${temp.kind}`, studentMessage: null, enrollmentId: null }
      : { allowed: false, reasonCode: "not_enrolled", studentMessage: null, enrollmentId: null };
  const [policy, hold, win] = await Promise.all([
    getPolicy(),
    prisma.enrolmentAccessHold.findFirst({
      where: { enrollmentId: live.id, status: "active" },
      select: { reasonCode: true, studentMessage: true },
    }),
    prisma.enrolmentWindow.findUnique({ where: { enrollmentId: live.id } }),
  ]);
  const d = decideAccess({
    status: live.status,
    window: win ? { startsAt: win.startsAt, endsAt: win.endsAt } : null,
    activeHold: hold,
    policy,
    now: new Date(),
  });
  if (!d.allowed && opts.log !== false) await logDenial(userId, courseId, d.reasonCode);
  return { ...d, enrollmentId: live.id };
}

async function logDenial(userId: string, courseId: string, reasonCode: string) {
  const k = `${userId}:${courseId}:${reasonCode}`;
  const last = recentLog.get(k) ?? 0;
  if (Date.now() - last < 300_000) return;
  recentLog.set(k, Date.now());
  if (recentLog.size > 5000) recentLog.clear();
  await prisma.enrolmentAccessDecision
    .create({ data: { userId, courseId, allowed: false, reasonCode } })
    .catch(() => undefined);
}

export async function decisionLog(filter: { courseId?: string; userId?: string; hours?: number }) {
  const since = new Date(Date.now() - Math.max(1, Math.min(filter.hours ?? 72, 720)) * 3_600_000);
  return prisma.enrolmentAccessDecision.findMany({
    where: {
      createdAt: { gte: since },
      ...(filter.courseId ? { courseId: filter.courseId } : {}),
      ...(filter.userId ? { userId: filter.userId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
}
