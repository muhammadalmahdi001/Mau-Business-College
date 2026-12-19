// A35 COM012 — examination reminders: the 24-hour and 1-hour exam reminders from A34 (CAL010) now go through the delivery pipeline (in-app plus email, in the learner's language, once per exam and offset); exam staff can also send a reminder now to those enrolled who haven't sat yet, and a learner can list their upcoming exams.
import { prisma } from "./prisma.js";
import { eventNotice, whenLabel } from "./a35-com-rules.js";
import { deliver } from "./delivery-core.js";
import {
  audit,
  fail,
  teachingAssessment,
  enrolledStudentIds,
  userIdOfStudent,
  myCourses,
} from "./a35-kit.js";

type Actor = { id: string; role: string };
/** The hook used by the CAL010 sweep: same text, but tracked, consent-aware and deduplicated across channels. */
export async function deliverExamReminder(
  userId: string,
  title: string,
  body: string,
  assessmentId: string,
  kind: string,
  offsetMinutes: number,
) {
  return deliver({
    userId,
    title,
    body,
    category: "exam",
    channels: ["in_app", "email"],
    ref: `exam:${assessmentId}:${kind}:${offsetMinutes}`,
    dedupeWindowMin: 2 * 1440,
  });
}
export async function remindSittingNow(assessmentId: string, actor: Actor) {
  const a = await teachingAssessment(actor, assessmentId);
  const when = a.scheduledAt ?? a.opensAt ?? a.closesAt;
  if (!when || when.getTime() < Date.now())
    return fail(409, "This assessment has no upcoming time to remind about.");
  const all = await enrolledStudentIds(a.courseId);
  const sat = new Set(
    (
      await prisma.submission.findMany({ where: { assessmentId }, select: { studentUserId: true } })
    ).map((s) => s.studentUserId),
  );
  let sent = 0,
    skipped = 0;
  for (const sid of all) {
    const uid = await userIdOfStudent(sid);
    if (!uid || sat.has(uid)) continue;
    const lang =
      (
        await prisma.studentPreference.findFirst({
          where: { studentUserId: uid },
          select: { language: true },
        })
      )?.language ?? "en";
    const c = eventNotice("exam", lang, { title: a.title, when: whenLabel(when, new Date()) });
    const r = await deliver({
      userId: uid,
      title: c.title,
      body: c.body,
      category: "exam",
      channels: ["in_app", "email"],
      ref: `exam-manual:${assessmentId}:${new Date().toISOString().slice(0, 13)}`,
      dedupeWindowMin: 60,
    });
    if (r.some((x) => x.status === "sent")) sent++;
    else skipped++;
  }
  await audit(actor.id, "COMM_EXAM_REMINDER_SENT", "Assessment", assessmentId, { sent, skipped });
  return { sent, skipped };
}
export async function myUpcomingExams(userId: string, now = new Date()) {
  const ids = (await myCourses(userId)).courses.map((c) => c.courseId);
  const rows = await prisma.assessment.findMany({
    where: {
      courseId: { in: ids },
      isDraft: false,
      OR: [{ scheduledAt: { gt: now } }, { opensAt: { gt: now } }, { closesAt: { gt: now } }],
    },
    select: {
      id: true,
      title: true,
      type: true,
      scheduledAt: true,
      opensAt: true,
      closesAt: true,
      courseId: true,
    },
    take: 100,
  });
  const sat = new Set(
    (
      await prisma.submission.findMany({
        where: { studentUserId: userId, assessmentId: { in: rows.map((r) => r.id) } },
        select: { assessmentId: true },
      })
    ).map((s) => s.assessmentId),
  );
  return rows
    .map((r) => ({
      ...r,
      when: r.scheduledAt ?? r.opensAt ?? r.closesAt,
      alreadySat: sat.has(r.id),
    }))
    .sort((a, b) => (a.when?.getTime() ?? 0) - (b.when?.getTime() ?? 0));
}
