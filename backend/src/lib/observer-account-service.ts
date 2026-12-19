// A37 IAM009 — guest and observer accounts. An OBSERVER account is read-only (the role-scope middleware refuses every write except sign-out / password change) and sees only
// what an active ObserverGrant names: one course's outline or one learner's attendance and enrolment progress. Grants expire (max 365 days) and can be revoked.
import { prisma } from "./prisma.js";
import { audit, fail, teachingCourse } from "./a35-kit.js";
import { grantActive, observerGrantProblem } from "./a37-iam-rules.js";
const GRANTERS = ["SUPER_ADMIN", "REGISTRAR", "PROGRAMME_COORDINATOR", "ICT_ADMIN", "PRINCIPAL"];
export async function grant(
  actor: { id: string; role: string },
  g: {
    userId: string;
    scope: "course" | "student";
    courseId?: string;
    studentId?: string;
    expiresAt: Date;
  },
  now = new Date(),
) {
  if (!GRANTERS.includes(actor.role)) return fail(403, "Not allowed.");
  const u =
    (await prisma.user.findUnique({ where: { id: g.userId }, select: { role: true } })) ??
    fail(404, "Account not found.");
  if (u.role !== "OBSERVER") return fail(400, "Grants can only be given to observer accounts.");
  const bad = observerGrantProblem(g, now);
  if (bad) return fail(400, bad);
  if (g.scope === "course") {
    await teachingCourse(actor, g.courseId!);
  } else if (
    !(await prisma.student.findUnique({ where: { id: g.studentId! }, select: { id: true } }))
  )
    return fail(404, "Learner not found.");
  const row = await prisma.observerGrant.create({
    data: {
      userId: g.userId,
      scope: g.scope,
      courseId: g.courseId ?? null,
      studentId: g.studentId ?? null,
      expiresAt: g.expiresAt,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "OBSERVER_GRANT_CREATED", "ObserverGrant", row.id, { scope: g.scope });
  return row;
}
export async function revoke(actor: { id: string; role: string }, id: string, now = new Date()) {
  if (!GRANTERS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.observerGrant.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: now },
  });
  if (!r.count) return fail(404, "No such active grant.");
  await audit(actor.id, "OBSERVER_GRANT_REVOKED", "ObserverGrant", id);
  return { revoked: true };
}
export async function myGrants(userId: string, now = new Date()) {
  return (
    await prisma.observerGrant.findMany({
      where: { userId, revokedAt: null },
      orderBy: { createdAt: "desc" },
      take: 50,
    })
  ).filter((g) => grantActive(g, now));
}
export async function viewCourse(userId: string, courseId: string, now = new Date()) {
  if (!(await myGrants(userId, now)).some((g) => g.scope === "course" && g.courseId === courseId))
    return fail(403, "You have not been given access to this course.");
  const c =
    (await prisma.course.findUnique({
      where: { id: courseId },
      select: { title: true, description: true, startDate: true, endDate: true },
    })) ?? fail(404, "Course not found.");
  const modules = await prisma.courseModule.findMany({
    where: { courseId },
    orderBy: { order: "asc" },
    select: {
      title: true,
      lessons: {
        where: { isPublished: true },
        orderBy: { order: "asc" },
        select: { title: true, contentType: true, durationMins: true },
      },
    },
  });
  await audit(userId, "OBSERVER_VIEWED_COURSE", "Course", courseId);
  return { ...c, modules };
}
export async function viewStudent(userId: string, studentId: string, now = new Date()) {
  if (
    !(await myGrants(userId, now)).some((g) => g.scope === "student" && g.studentId === studentId)
  )
    return fail(403, "You have not been given access to this learner.");
  const s =
    (await prisma.student.findUnique({
      where: { id: studentId },
      select: {
        fullName: true,
        intake: true,
        studyMode: true,
        programme: { select: { name: true } },
      },
    })) ?? fail(404, "Learner not found.");
  const att = await prisma.attendanceRecord.groupBy({
    by: ["status"],
    where: { studentId },
    _count: { _all: true },
  });
  const enrol = await prisma.enrollment.groupBy({
    by: ["status"],
    where: { studentId },
    _count: { _all: true },
  });
  await audit(userId, "OBSERVER_VIEWED_STUDENT", "Student", studentId); // grades and contact details are deliberately not part of an observer view
  return {
    name: s.fullName,
    programme: s.programme.name,
    intake: s.intake,
    studyMode: s.studyMode,
    attendance: Object.fromEntries(att.map((a) => [a.status, a._count._all])),
    enrolments: Object.fromEntries(enrol.map((e) => [e.status, e._count._all])),
  };
}
export const listForAccount = async (actor: { role: string }, userId: string) =>
  GRANTERS.includes(actor.role)
    ? prisma.observerGrant.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
    : fail(403, "Not allowed.");
