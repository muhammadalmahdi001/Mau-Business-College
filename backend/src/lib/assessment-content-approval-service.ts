// A46 AI096 — approval of AI-generated assessment content: AI-drafted questions, wrong answers, rubrics, blueprints and classifications may not be used in an assessment until a second person (not the drafter) approves them. Approving a question set adds the questions to the bank as approved; approving wrong answers updates a question that is not in a live assessment; approving a rubric sets the assessment's rubric.
import * as K from "./a46-ai-kit.js";
import { createBankQuestion } from "./question-bank-service.js";
import {
  approvable,
  approvalTransition,
  reviewProblem,
  isAssessmentType,
} from "./a46-ai2-rules.js";
import { toStoredRubric, type RubricCriterion } from "./a46-ai-rules.js";

const ASSESSORS = [
  "EXAMINATION_OFFICER",
  "TRAINER",
  "SUPER_ADMIN",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "QA_OFFICER",
] as const;
const mustAssess = async (actor: K.Actor, courseId: string | null) => {
  if (!(ASSESSORS as readonly string[]).includes(actor.role))
    K.fail(403, "Only assessors and the examination office review assessment drafts.");
  if (courseId) await K.mustTeachCourse(actor, courseId);
};
async function load(id: string) {
  const r = await K.prisma.a46AiApproval.findUnique({ where: { id } });
  if (!r || r.kind !== "assessment") return K.fail(404, "Draft not found.");
  return r;
}
export async function queue(actor: K.Actor, q: { courseId?: string; status?: string } = {}) {
  await mustAssess(actor, q.courseId ?? null);
  const rows = await K.prisma.a46AiApproval.findMany({
    where: {
      kind: "assessment",
      status: q.status ?? "draft",
      ...(q.courseId ? { courseId: q.courseId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    contentType: r.contentType,
    title: r.title,
    courseId: r.courseId,
    requestedById: r.requestedById,
    canApprove: r.requestedById !== actor.id,
    blockers: approvable(r.contentType, r.draft),
    createdAt: r.createdAt,
  }));
}
export async function open(actor: K.Actor, id: string) {
  const r = await load(id);
  await mustAssess(actor, r.courseId);
  return {
    ...r,
    blockers: approvable(r.contentType, r.draft),
    canApprove: r.requestedById !== actor.id,
  };
}
export async function decide(
  actor: K.Actor,
  id: string,
  i: { decision: "approved" | "rejected" | "withdrawn"; note?: string; draft?: unknown },
) {
  const r = await load(id);
  if (!isAssessmentType(r.contentType)) return K.fail(400, "This is not assessment content.");
  const bad = approvalTransition(r.status, i.decision);
  if (bad) return K.fail(409, bad);
  if (i.decision === "withdrawn") {
    if (r.requestedById !== actor.id) return K.fail(403, "Only the drafter can withdraw it.");
    return K.prisma.a46AiApproval.update({
      where: { id },
      data: { status: "withdrawn", decidedAt: new Date(), reviewerId: actor.id },
    });
  }
  await mustAssess(actor, r.courseId);
  const p = reviewProblem({
    reviewerId: actor.id,
    requestedById: r.requestedById,
    to: i.decision,
    note: i.note,
    fourEyes: true,
    contentType: r.contentType,
  });
  if (p) return K.fail(403, p);
  if (i.decision === "rejected")
    return K.prisma.a46AiApproval.update({
      where: { id },
      data: {
        status: "rejected",
        note: i.note ?? null,
        reviewerId: actor.id,
        decidedAt: new Date(),
      },
    });
  const draft = i.draft ?? r.draft;
  const blockers = approvable(r.contentType, draft);
  if (blockers.length)
    return K.fail(422, `It cannot be approved yet: ${blockers.slice(0, 3).join(" ")}`);
  const applied = await apply(actor, r.contentType, r.courseId, draft);
  const row = await K.prisma.a46AiApproval.update({
    where: { id },
    data: {
      status: "approved",
      draft: K.j(draft),
      note: i.note ?? null,
      reviewerId: actor.id,
      decidedAt: new Date(),
      appliedRef: applied.ref,
    },
  });
  await K.audit(actor.id, "ai.assessment.approve", "A46AiApproval", id, {
    contentType: r.contentType,
    applied: applied.ref,
  });
  return { ...row, notApplied: applied.note };
}
type Applied = { ref: string | null; note: string | null };
async function apply(
  actor: K.Actor,
  type: string,
  courseId: string | null,
  draft: any,
): Promise<Applied> {
  if (!courseId) return { ref: null, note: "No course, so nothing was added." };
  const unitId = await K.kb(courseId);
  if (type === "question" || type === "question_set") {
    const qs: any[] = Array.isArray(draft.questions) ? draft.questions : [draft];
    const ids: string[] = [];
    for (const q of qs) {
      const made = await createBankQuestion(actor, {
        unitId,
        type: q.type ?? "mcq",
        prompt: String(q.prompt),
        options: q.options,
        correctAnswer: q.correctAnswer ?? q.correct,
        marks: q.marks ?? 1,
        difficulty: q.difficulty ?? "medium",
        topic: q.topic,
        explanation: q.explanation,
      });
      await K.prisma.question.update({ where: { id: made.id }, data: { approvedById: actor.id } });
      ids.push(made.id);
    }
    return { ref: `questions:${ids.join(",")}`, note: null };
  }
  if (type === "distractors") {
    if (!draft.questionId)
      return {
        ref: null,
        note: "Approved, but no question was named, so the wrong answers are saved on the draft only.",
      };
    const live = await K.prisma.assessmentQuestion.count({
      where: { questionId: draft.questionId, assessment: { isDraft: false } },
    });
    if (live)
      return {
        ref: null,
        note: "The question is in a live assessment and cannot change; add the wrong answers to a new question.",
      };
    const opts = [...(draft.distractors as string[]), draft.correct as string];
    const seed = [...String(draft.stem)].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 7);
    const sorted = opts
      .map((o, i) => ({ o, k: (seed ^ (i * 2654435761)) >>> 0 }))
      .sort((a, b) => a.k - b.k)
      .map((x) => x.o);
    await K.prisma.question.update({
      where: { id: draft.questionId },
      data: { options: sorted, correctAnswer: draft.correct },
    });
    return { ref: `question:${draft.questionId}`, note: null };
  }
  if (type === "rubric") {
    if (!draft.assessmentId)
      return {
        ref: null,
        note: "Approved, but no assessment was named; attach it from the assessment page.",
      };
    const criteria = toStoredRubric(draft.criteria as RubricCriterion[]);
    await K.prisma.rubric.upsert({
      where: { assessmentId: draft.assessmentId },
      create: { assessmentId: draft.assessmentId, criteria: K.j(criteria), createdById: actor.id },
      update: { criteria: K.j(criteria) },
    });
    return { ref: `rubric:${draft.assessmentId}`, note: null };
  }
  if (type === "classification") {
    const rows: any[] = Array.isArray(draft.items) ? draft.items : [];
    for (const x of rows)
      await K.prisma.a46QuestionClass.upsert({
        where: { questionId: x.questionId },
        create: {
          questionId: x.questionId,
          bloom: x.bloom,
          difficulty: x.difficulty,
          topic: x.topic ?? null,
          confidence: x.confidence ?? 0,
          source: "ai",
          status: "accepted",
          decidedById: actor.id,
        },
        update: {
          bloom: x.bloom,
          difficulty: x.difficulty,
          topic: x.topic ?? null,
          status: "accepted",
          decidedById: actor.id,
        },
      });
    return { ref: `classes:${rows.length}`, note: null };
  }
  return {
    ref: null,
    note: "Approved. Use the approved draft from the examination blueprint screen.",
  };
}
export async function approvedFor(actor: K.Actor, courseId: string, contentType: string) {
  await mustAssess(actor, courseId);
  return K.prisma.a46AiApproval.findMany({
    where: { kind: "assessment", courseId, contentType, status: "approved" },
    orderBy: { decidedAt: "desc" },
    take: 30,
  });
}
