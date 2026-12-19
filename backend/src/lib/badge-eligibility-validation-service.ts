// A41 GAM012 — badge eligibility validation. Before any badge is awarded (by hand or by criteria) this checks the learner is enrolled, the badge's criteria exist and the real facts meet them: course completed, grade at least X%, attendance at least X%. It returns every reason a learner is not eligible. `explain` tells a learner what is missing for each badge on their courses; `eligibleNow` lists learners who qualify but have not been given the badge.
import { prisma } from "./prisma.js";
import { eligibility, type Facts } from "./a41-gam-rules.js";
import { attendanceRate } from "./attendance-rules.js";
import { buildGradebook } from "./gradebook-service.js";
import { fail, mustBeStudent, scopeOf, type Actor } from "./a41-kit.js";
import { requireTeaches } from "../routes/a33-route-kit.js";
async function factsFor(
  studentId: string,
  userId: string,
  courseId: string,
  need: { grade: boolean; attendance: boolean },
): Promise<Facts> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { unitId: true },
  });
  const enrol = course
    ? await prisma.enrollment.findFirst({
        where: { studentId, OR: [{ courseId }, { unitId: course.unitId }] },
        orderBy: { createdAt: "desc" },
        select: { status: true },
      })
    : null;
  const att = need.attendance
    ? attendanceRate(
        await prisma.attendanceRecord.findMany({
          where: { studentId, courseId },
          select: { status: true, present: true },
        }),
      ).rate
    : null;
  const percent = need.grade
    ? ((await buildGradebook(courseId, { forUserId: userId }))?.rows[0]?.overall.percent ?? null)
    : null;
  return {
    enrolled: !!enrol && enrol.status !== "withdrawn",
    completed: enrol?.status === "completed",
    percent,
    attendanceRate: att,
  };
}
export async function check(studentId: string, badgeId: string) {
  const [st, badge, crit] = await Promise.all([
    prisma.student.findUnique({ where: { id: studentId }, select: { id: true, userId: true } }),
    prisma.badge.findUnique({ where: { id: badgeId }, select: { id: true, name: true } }),
    prisma.badgeCriteria.findUnique({ where: { badgeId } }),
  ]);
  if (!st) return fail(404, "Learner not found.");
  if (!badge) return fail(404, "Badge not found.");
  const held = !!(await prisma.studentBadge.findUnique({
    where: { studentId_badgeId: { studentId, badgeId } },
  }));
  if (held)
    return {
      badge: badge.name,
      eligible: false,
      alreadyHeld: true,
      reasons: ["The learner already holds this badge."],
    };
  if (!crit?.courseId)
    return {
      badge: badge.name,
      ...eligibility(crit ? { kind: crit.kind, threshold: crit.threshold } : null, {
        enrolled: true,
        completed: false,
        percent: null,
        attendanceRate: null,
      }),
      alreadyHeld: false,
    };
  const f = await factsFor(st.id, st.userId, crit.courseId, {
    grade: crit.kind === "grade_at_least",
    attendance: crit.kind === "attendance_at_least",
  });
  return {
    badge: badge.name,
    ...eligibility({ kind: crit.kind, threshold: crit.threshold }, f),
    alreadyHeld: false,
    facts: { completed: f.completed, percent: f.percent, attendanceRate: f.attendanceRate },
  };
}
export async function validateAward(actor: Actor, studentId: string, badgeId: string) {
  const r = await check(studentId, badgeId);
  if ("alreadyHeld" in r && r.alreadyHeld)
    return fail(409, "The learner already holds this badge.");
  const crit = await prisma.badgeCriteria.findUnique({ where: { badgeId } });
  if (crit && crit.kind !== "manual" && !r.eligible)
    return fail(409, `Not eligible: ${r.reasons.join(" ")}`);
  return r;
}
export async function explain(actor: Actor) {
  const st = await mustBeStudent(actor),
    scope = await scopeOf(actor),
    crits = await prisma.badgeCriteria.findMany({
      where: { courseId: { in: scope.courseIds }, kind: { not: "manual" } },
      take: 50,
    }),
    out = [];
  for (const c of crits)
    out.push({ badgeId: c.badgeId, courseId: c.courseId, ...(await check(st.id, c.badgeId)) });
  return out;
}
export async function eligibleNow(actor: Actor, courseId: string) {
  await requireTeaches(actor, courseId);
  const crits = await prisma.badgeCriteria.findMany({
      where: { courseId, kind: { not: "manual" } },
    }),
    enrol = await prisma.enrollment.findMany({
      where: { courseId, status: { not: "withdrawn" } },
      select: { studentId: true },
      take: 300,
    }),
    out: { badgeId: string; studentId: string }[] = [];
  for (const c of crits)
    for (const e of enrol) {
      const r = await check(e.studentId, c.badgeId);
      if (r.eligible) out.push({ badgeId: c.badgeId, studentId: e.studentId });
    }
  return { count: out.length, rows: out };
}
