// A36 LIB044 — reading-list completion tracking: a learner sees how much of each of their course lists (and its required part) is done; a trainer sees per-learner completion and who is behind on required items for earlier weeks.
import { prisma } from "./prisma.js";
import { fail, teachingCourse, enrolledStudentIds, userIdOfStudent, notify } from "./a35-kit.js";
import { behindOn, completionSummary } from "./a36-lib-rules.js";
import { listOf } from "./course-reading-list-service.js";
import type { Actor } from "./library-policy-core.js";
const progressMap = async (userIds: string[], resourceIds: string[]) => {
  const rows = await prisma.readingProgress.findMany({
    where: { userId: { in: userIds }, resourceId: { in: resourceIds } },
    select: { userId: true, resourceId: true, percent: true },
    take: 50_000,
  });
  const m = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (!m.has(r.userId)) m.set(r.userId, new Map());
    m.get(r.userId)!.set(r.resourceId, r.percent);
  }
  return m;
};
export async function myListCompletion(userId: string, listId: string) {
  const l =
    (await prisma.courseReadingList.findUnique({ where: { id: listId } })) ??
    fail(404, "Reading list not found.");
  const items = await prisma.courseReadingItem.findMany({ where: { listId } });
  const p = await progressMap(
    [userId],
    items.map((i) => i.resourceId),
  );
  return { listId, title: l.title, ...completionSummary(items, p.get(userId) ?? new Map()) };
}
export async function classCompletion(actor: Actor, listId: string, currentWeek = 0) {
  const l = await listOf(actor, listId);
  const items = await prisma.courseReadingItem.findMany({ where: { listId } });
  const sids = await enrolledStudentIds(l.courseId);
  const students = await prisma.student.findMany({
    where: { id: { in: sids } },
    select: { id: true, userId: true, fullName: true },
    take: 500,
  });
  const p = await progressMap(
    students.map((s) => s.userId),
    items.map((i) => i.resourceId),
  );
  const rows = students.map((s) => {
    const mine = p.get(s.userId) ?? new Map();
    return {
      studentId: s.id,
      name: s.fullName,
      ...completionSummary(items, mine),
      behindOn: currentWeek ? behindOn(items, mine, currentWeek).length : 0,
    };
  });
  return {
    listId,
    learners: rows.length,
    averagePercent: rows.length
      ? Math.round(rows.reduce((a, r) => a + r.percent, 0) / rows.length)
      : 0,
    rows: rows.sort((a, b) => a.requiredPercent - b.requiredPercent),
  };
}
export async function nudgeBehind(actor: Actor, listId: string, currentWeek: number) {
  const l = await listOf(actor, listId);
  const report = await classCompletion(actor, listId, currentWeek);
  let sent = 0;
  for (const r of report.rows.filter((x) => x.behindOn > 0)) {
    const uid = await userIdOfStudent(r.studentId);
    if (uid) {
      await notify(
        uid,
        "Reading to catch up on",
        `You have ${r.behindOn} required reading item(s) from earlier weeks on "${l.title}".`,
      );
      sent++;
    }
  }
  await teachingCourse(actor, l.courseId);
  return { notified: sent };
}
