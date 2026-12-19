// A9 (TRN039/TRN037, STU027) — database side of trainer/student messaging and office hours.
import { prisma } from "./prisma.js";
import { loadStudentCourseScope } from "./student-course-scope-db.js";
import { messageBodyProblem, messageVerdict } from "./trainer-student-comms.js";
import { rateProblemFor } from "./student-trainer-messaging-service.js"; // A34 STU029
import { newMessageNotice } from "./language-preference-service.js"; // A34 STU040

/** Do these two accounts share a course, one as its lead or co-teacher and the other as a live student on its roster? */
export async function shareACourse(trainerUserId: string, studentUserId: string): Promise<boolean> {
  const student = await prisma.student.findUnique({
    where: { userId: studentUserId },
    select: { id: true },
  });
  const trainer = await prisma.trainer.findUnique({
    where: { userId: trainerUserId },
    select: { id: true },
  });
  if (!student || !trainer) return false;
  const scope = await loadStudentCourseScope(student.id);
  if (scope.length === 0) return false;
  const hit = await prisma.course.count({
    where: {
      id: { in: scope.map((c) => c.courseId) },
      OR: [
        { trainerId: trainer.id },
        {
          coTrainers: {
            some: { trainerId: trainer.id, role: { in: ["CO_TRAINER", "ASSISTANT"] } },
          },
        },
      ],
    },
  });
  return hit > 0;
}

export async function sendDirectMessage(
  sender: { id: string; role: string },
  recipientId: string,
  body: string,
) {
  const bad = messageBodyProblem(body);
  if (bad) return { ok: false as const, status: 400, message: bad };
  const recipient = await prisma.user.findUnique({
    where: { id: recipientId },
    select: { id: true, role: true },
  });
  const learnerIsSender = sender.role === "STUDENT" || sender.role === "ALUMNUS";
  const same = recipient
    ? await shareACourse(
        learnerIsSender ? recipient.id : sender.id,
        learnerIsSender ? sender.id : recipient.id,
      )
    : false;
  const verdict = messageVerdict({
    senderRole: sender.role,
    recipientRole: recipient?.role ?? null,
    sameCourse: same,
    sameUser: sender.id === recipientId,
  });
  if (!verdict.ok) return verdict;
  const tooFast = await rateProblemFor(sender.id); // A34 STU029
  if (tooFast) return { ok: false as const, status: 429, message: tooFast };
  const message = await prisma.directMessage.create({
    data: { senderId: sender.id, recipientId, body: body.trim() },
  });
  // A14 (COM021): the "new message" notice respects the recipient's in-app switch (the message itself is always delivered).
  const pref = await prisma.notificationPreference
    .findUnique({ where: { userId: recipientId }, select: { inApp: true } })
    .catch(() => null);
  if (pref?.inApp !== false) {
    const notice = await newMessageNotice(recipientId).catch(() => ({
      title: "New message",
      body: "You have a new message. Open Messages to read it.",
    })); // A34 STU040: in the recipient's language
    await prisma.notification
      .create({
        data: {
          userId: recipientId,
          channel: "in_app",
          title: notice.title,
          body: notice.body,
          sentAt: new Date(),
        },
      })
      .catch(() => undefined);
  }
  return { ok: true as const, value: message };
}

/** Trainers a student can write to: lead and co-trainers of the courses they are on. */
export async function trainersForStudent(studentId: string) {
  const scope = await loadStudentCourseScope(studentId);
  const courses = await prisma.course.findMany({
    where: { id: { in: scope.map((c) => c.courseId) } },
    select: {
      title: true,
      trainer: { select: { userId: true, fullName: true } },
      coTrainers: { select: { trainer: { select: { userId: true, fullName: true } } } },
    },
  });
  const byUser = new Map<string, { userId: string; fullName: string; courses: string[] }>();
  for (const c of courses) {
    for (const t of [c.trainer, ...c.coTrainers.map((x) => x.trainer)]) {
      if (!t) continue;
      const e = byUser.get(t.userId) ?? { userId: t.userId, fullName: t.fullName, courses: [] };
      e.courses.push(c.title);
      byUser.set(t.userId, e);
    }
  }
  return [...byUser.values()].sort((a, b) => a.fullName.localeCompare(b.fullName));
}
