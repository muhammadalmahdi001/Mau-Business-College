// A34 STU026 — feedback acknowledgement: after a result with written feedback, the learner confirms they have read it, or says what is unclear (which goes to the trainer as a message); trainers see who has not acknowledged; the "feedback waiting" list feeds the outstanding-task summary.
import { prisma } from "./prisma.js";
import { ackProblem, unackedFeedback } from "./a34-stu-rules.js";
import { audit, fail, notify } from "./a34-kit.js";
import { canViewCourseAsStaff } from "./course-access.js";

export async function acknowledge(
  userId: string,
  submissionId: string,
  input: { understood: boolean; question?: string | null },
) {
  const s = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: {
      id: true,
      studentUserId: true,
      gradedAt: true,
      feedback: true,
      gradedById: true,
      assignment: { select: { title: true } },
      assessment: { select: { title: true } },
    },
  });
  if (!s || s.studentUserId !== userId) return fail(404, "Result not found.");
  const already = !!(await prisma.feedbackAck.findUnique({
    where: { submissionId_studentUserId: { submissionId, studentUserId: userId } },
  }));
  const bad = ackProblem({
    graded: !!s.gradedAt,
    hasFeedback: !!s.feedback?.trim(),
    alreadyAcked: already,
    question: input.question ?? null,
    understood: input.understood,
  });
  if (bad) fail(400, bad);
  const row = await prisma.feedbackAck.create({
    data: {
      submissionId,
      studentUserId: userId,
      understood: input.understood,
      question: input.question?.trim() || null,
    },
  });
  if (!input.understood && s.gradedById) {
    await prisma.directMessage
      .create({
        data: {
          senderId: userId,
          recipientId: s.gradedById,
          body: `About my feedback on "${s.assignment?.title ?? s.assessment?.title ?? "my result"}": ${input.question!.trim()}`,
        },
      })
      .catch(() => undefined);
    await notify(
      s.gradedById,
      "A learner has a question about your feedback",
      s.assignment?.title ?? s.assessment?.title ?? "",
    );
  }
  await audit(userId, "FEEDBACK_ACKNOWLEDGED", "Submission", submissionId, {
    understood: input.understood,
  });
  return row;
}
export async function feedbackWaiting(userId: string, now = new Date()) {
  const subs = await prisma.submission.findMany({
    where: { studentUserId: userId, gradedAt: { not: null }, feedback: { not: null } },
    select: {
      id: true,
      gradedAt: true,
      feedback: true,
      assignment: { select: { title: true } },
      assessment: { select: { title: true } },
    },
    orderBy: { gradedAt: "desc" },
    take: 200,
  });
  const acked = new Set(
    (
      await prisma.feedbackAck.findMany({
        where: { studentUserId: userId, submissionId: { in: subs.map((s) => s.id) } },
        select: { submissionId: true },
      })
    ).map((a) => a.submissionId),
  );
  const title = new Map(
    subs.map((s) => [s.id, s.assignment?.title ?? s.assessment?.title ?? "Result"]),
  );
  return unackedFeedback(subs, acked, now).map((u) => ({ ...u, title: title.get(u.id) }));
}
/** Trainer view for one assignment: who has read their feedback and who raised a question. */
export async function acknowledgementReport(
  assignmentId: string,
  actor: { id: string; role: string },
) {
  const a = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    select: { courseId: true },
  });
  if (!a) return fail(404, "Assignment not found.");
  if (!(await canViewCourseAsStaff(actor, a.courseId))) fail(403, "You can't see this assignment.");
  const subs = await prisma.submission.findMany({
    where: { assignmentId, gradedAt: { not: null }, feedback: { not: null } },
    select: { id: true, studentUserId: true },
  });
  const acks = await prisma.feedbackAck.findMany({
    where: { submissionId: { in: subs.map((s) => s.id) } },
  });
  const by = new Map(acks.map((x) => [x.submissionId, x]));
  return {
    withFeedback: subs.length,
    acknowledged: acks.length,
    questions: acks
      .filter((x) => !x.understood)
      .map((x) => ({
        submissionId: x.submissionId,
        studentUserId: x.studentUserId,
        question: x.question,
        at: x.at,
      })),
    notYetRead: subs.filter((s) => !by.has(s.id)).map((s) => s.studentUserId),
  };
}
