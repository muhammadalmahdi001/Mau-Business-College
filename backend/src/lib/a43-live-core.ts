// A43 LIVE — session context and guards shared by the live-class services.
import { prisma } from "./prisma.js";
import {
  fail,
  notify,
  canTeachCourse,
  canAccessCourseContent,
  isOversight,
  CONTENT_MANAGERS,
  type Actor,
} from "./a43-kit.js";
export type SessionCtx = {
  id: string;
  courseId: string;
  title: string;
  hostUserId: string;
  scheduledAt: Date;
  durationMinutes: number;
  status: string;
  startedAt: Date | null;
  endedAt: Date | null;
  meetingId: string;
  externalUrl: string | null;
  provider: string;
  recordingUrl: string | null;
  courseTitle: string;
};
export async function sessionCtx(id: string): Promise<SessionCtx> {
  const s = await prisma.liveClassSession.findUnique({
    where: { id },
    select: {
      id: true,
      courseId: true,
      title: true,
      hostUserId: true,
      scheduledAt: true,
      durationMinutes: true,
      status: true,
      startedAt: true,
      endedAt: true,
      meetingId: true,
      externalUrl: true,
      provider: true,
      recordingUrl: true,
    },
  });
  if (!s) return fail(404, "Live class not found.");
  const c = await prisma.course.findUnique({ where: { id: s.courseId }, select: { title: true } });
  return { ...s, status: String(s.status), courseTitle: c?.title ?? "" };
}
export async function mustHost(actor: Actor, id: string) {
  const s = await sessionCtx(id);
  if (
    s.hostUserId === actor.id ||
    ((CONTENT_MANAGERS as readonly string[]).includes(actor.role) && isOversight(actor.role)) ||
    (actor.role === "TRAINER" && (await canTeachCourse(actor, s.courseId)))
  )
    return s;
  return fail(403, "Only the host or the course's trainer can do this.");
}
export async function mustJoin(actor: Actor, id: string) {
  const s = await sessionCtx(id);
  if (!(await canAccessCourseContent(actor, s.courseId)))
    return fail(403, "You are not part of this class.");
  return s;
}
export const isHostLike = (actor: Actor, s: SessionCtx) =>
  s.hostUserId === actor.id || actor.role !== "STUDENT";
export async function enrolledUserIds(courseId: string): Promise<string[]> {
  const en = await prisma.enrollment.findMany({
    where: { courseId, status: "in_progress" },
    select: { studentId: true },
    take: 3000,
  });
  const st = await prisma.student.findMany({
    where: { id: { in: en.map((e) => e.studentId) } },
    select: { userId: true },
    take: 3000,
  });
  return st.map((s) => s.userId);
}
export async function displayNameOf(userId: string) {
  return (
    (await prisma.student.findUnique({ where: { userId }, select: { fullName: true } }))
      ?.fullName ??
    (await prisma.trainer.findUnique({ where: { userId }, select: { fullName: true } }))
      ?.fullName ??
    (await prisma.user.findUnique({ where: { id: userId }, select: { email: true } }))?.email ??
    "Guest"
  );
}
export async function logEvent(
  sessionId: string,
  userId: string,
  kind: string,
  detail: Record<string, unknown> = {},
  at = new Date(),
) {
  return prisma.a43LiveEvent.create({
    data: { sessionId, userId, kind, at, detail: detail as never },
  });
}
export { notify };
