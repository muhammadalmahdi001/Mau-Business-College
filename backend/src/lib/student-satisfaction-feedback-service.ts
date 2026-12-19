// A41 WEL018 — student satisfaction feedback on support received. A learner rates (1–5) a counselling request, accommodation decision, difficulty or barrier report they raised — only after it has been handled, once per item (re-rating updates). Staff see averages and the share satisfied (4–5) by kind; individual comments are shown without the learner's name.
import { prisma } from "./prisma.js";
import { ratingProblem, satisfactionSummary, SUBJECT_KINDS } from "./a41-wel-rules.js";
import { addDays, audit, fail, mustBeRole, mustBeStudent, type Actor } from "./a41-kit.js";
export const kinds = () => SUBJECT_KINDS;
async function handled(kind: string, id: string, studentId: string) {
  switch (kind) {
    case "counselling": {
      const r = await prisma.counsellingRequest.findFirst({ where: { id, studentId } });
      return r ? r.status !== "requested" : null;
    }
    case "accommodation": {
      const r = await prisma.accommodationRequest.findFirst({ where: { id, studentId } });
      return r ? r.status !== "submitted" : null;
    }
    case "difficulty": {
      const r = await prisma.academicDifficultyReport.findFirst({ where: { id, studentId } });
      return r ? r.status !== "open" : null;
    }
    case "barrier": {
      const r = await prisma.learningBarrierReport.findFirst({ where: { id, studentId } });
      return r ? r.status !== "open" : null;
    }
    case "resource":
      return !!(await prisma.wellbeingResource.findUnique({ where: { id } }));
    case "message":
      return !!(await prisma.supportMessage.findFirst({
        where: { threadStudentId: studentId, authorRole: "staff" },
      }));
    default:
      return null;
  }
}
export async function rate(
  actor: Actor,
  o: { kind: string; subjectId: string; rating: number; comment?: string },
) {
  const st = await mustBeStudent(actor),
    bad = ratingProblem(o.kind, o.rating, o.comment);
  if (bad) return fail(400, bad);
  const ok = await handled(o.kind, o.subjectId, st.id);
  if (ok === null) return fail(404, "That item is not yours.");
  if (!ok) return fail(409, "You can rate support once it has been handled.");
  const row = await prisma.supportSatisfaction.upsert({
    where: {
      studentId_subjectKind_subjectId: {
        studentId: st.id,
        subjectKind: o.kind,
        subjectId: o.subjectId,
      },
    },
    create: {
      studentId: st.id,
      subjectKind: o.kind,
      subjectId: o.subjectId,
      rating: o.rating,
      comment: o.comment?.trim() || null,
    },
    update: { rating: o.rating, comment: o.comment?.trim() || null },
  });
  await audit(actor.id, "SUPPORT_RATED", "SupportSatisfaction", row.id, {
    kind: o.kind,
    rating: o.rating,
  });
  return row;
}
export async function mine(actor: Actor) {
  const st = await mustBeStudent(actor);
  return prisma.supportSatisfaction.findMany({
    where: { studentId: st.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}
export async function summary(actor: Actor, days = 90, now = new Date()) {
  mustBeRole(actor, [
    "COUNSELLOR",
    "SUPER_ADMIN",
    "PRINCIPAL",
    "QA_OFFICER",
    "PROGRAMME_COORDINATOR",
    "DEPUTY_PRINCIPAL",
    "REGISTRAR",
  ]);
  const rows = await prisma.supportSatisfaction.findMany({
    where: { createdAt: { gte: addDays(now, -Math.min(Math.max(days, 1), 730)) } },
    select: { subjectKind: true, rating: true, comment: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 5000,
  });
  return {
    ...satisfactionSummary(rows),
    comments: rows
      .filter((r) => r.comment)
      .slice(0, 20)
      .map((r) => ({ kind: r.subjectKind, rating: r.rating, comment: r.comment, at: r.createdAt })),
  };
}
