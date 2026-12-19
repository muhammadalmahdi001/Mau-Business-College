// A40 APL002 — grade clarification requests. A learner who does not understand a grade asks a question first, without a formal appeal: the request goes to the trainer who teaches the course (or the examination office), who answers in writing; if the answer does not settle it the learner can escalate to a formal examination appeal. Eligibility and the window use the same rules as appeals.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { forAssessment } from "./appeal-eligibility-service.js";
import { outcomeMessage } from "./a40-apl-rules.js";
import { fileExamAppeal } from "./exam-service.js";
type Actor = { id: string; role: string };
const ANSWERERS = [
  "TRAINER",
  "EXAMINATION_OFFICER",
  "REGISTRAR",
  "SUPER_ADMIN",
  "PROGRAMME_COORDINATOR",
];
export async function ask(user: Actor, o: { assessmentId: string; question: string }) {
  if (o.question.trim().length < 10 || o.question.length > 2000)
    return fail(400, "Ask your question in 10 to 2000 characters.");
  const st = await prisma.student.findUnique({ where: { userId: user.id }, select: { id: true } });
  if (!st) return fail(404, "No student record for this account.");
  const e = (await forAssessment(user.id, o.assessmentId)) as {
    eligible: boolean;
    problems: string[];
  };
  if (!e.eligible) return fail(409, e.problems.join(" "));
  if (
    await prisma.appeal.count({
      where: {
        studentId: st.id,
        assessmentId: o.assessmentId,
        type: "clarification",
        status: { not: "decided" },
      },
    })
  )
    return fail(409, "You already have an open question about this result.");
  const a = await prisma.assessment.findUnique({
      where: { id: o.assessmentId },
      select: { title: true, course: { select: { trainer: { select: { userId: true } } } } },
    }),
    appeal = await prisma.appeal.create({
      data: {
        studentId: st.id,
        type: "clarification",
        reason: o.question.trim(),
        assessmentId: o.assessmentId,
      },
    });
  const to = a?.course?.trainer?.userId;
  if (to)
    await notify(to, "A learner asked about a grade", `${a?.title}: ${o.question.slice(0, 200)}`);
  await audit(user.id, "GRADE_CLARIFICATION_ASKED", "Appeal", appeal.id, {
    assessmentId: o.assessmentId,
  });
  return appeal;
}
export async function answer(actor: Actor, appealId: string, text: string, now = new Date()) {
  if (!ANSWERERS.includes(actor.role)) return fail(403, "Not allowed.");
  if (text.trim().length < 10) return fail(400, "Write an answer of at least 10 characters.");
  const a = await prisma.appeal.findUnique({
    where: { id: appealId },
    include: { student: { select: { userId: true } } },
  });
  if (!a || a.type !== "clarification") return fail(404, "Clarification request not found.");
  if (a.status === "decided") return fail(409, "Already answered.");
  if (a.student.userId === actor.id) return fail(403, "You cannot answer your own question.");
  const row = await prisma.appeal.update({
      where: { id: appealId },
      data: {
        status: "decided",
        outcome: "answered",
        decision: text.trim(),
        decidedById: actor.id,
        decidedAt: now,
      },
    }),
    m = outcomeMessage("answered", text.trim(), appealId);
  await notify(a.student.userId, m.title, m.body);
  await audit(actor.id, "GRADE_CLARIFICATION_ANSWERED", "Appeal", appealId, {});
  return row;
}
export async function escalate(user: Actor, appealId: string, reason: string) {
  const a = await prisma.appeal.findUnique({
    where: { id: appealId },
    include: { student: { select: { userId: true } } },
  });
  if (!a || a.type !== "clarification" || a.student.userId !== user.id)
    return fail(404, "Clarification request not found.");
  if (a.status !== "decided") return fail(409, "Wait for the answer first.");
  if (!a.assessmentId) return fail(400, "This request is not tied to an assessment.");
  return fileExamAppeal(user, { assessmentId: a.assessmentId, reason });
}
export const mine = async (user: Actor) => {
  const st = await prisma.student.findUnique({ where: { userId: user.id }, select: { id: true } });
  return st
    ? prisma.appeal.findMany({
        where: { studentId: st.id, type: "clarification" },
        orderBy: { createdAt: "desc" },
        take: 30,
      })
    : [];
};
