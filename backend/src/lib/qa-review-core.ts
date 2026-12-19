// A34 — shared plumbing for the QA review services (QA008/009/012/013/014/020/021/022): what a "subject" is, and the one table (QaReview) every review kind writes to.
import { prisma } from "./prisma.js";
import { hashSeed } from "./quiz-scoring.js";
import { fail } from "./a34-kit.js";
import {
  canCloseAccessibility,
  findingsProblem,
  isKind,
  isStale,
  KINDS,
  reviewOutcome,
  type Finding,
  type ReviewKind,
} from "./a34-qa-rules.js";
import { notify } from "./a34-kit.js";

export type Subject = {
  type: string;
  id: string;
  title: string;
  ownerId: string | null;
  version: number;
  courseId: string | null;
  raw: unknown;
};
const h = (v: unknown) => hashSeed(JSON.stringify(v ?? null)) & 0x7fffffff;
export async function loadSubject(type: string, id: string): Promise<Subject> {
  switch (type) {
    case "marking_guide": {
      const g = await prisma.markingGuide.findUnique({ where: { assignmentId: id } });
      const a = await prisma.assignment.findUnique({
        where: { id },
        select: { title: true, courseId: true },
      });
      if (!g || !a) return fail(404, "This assignment has no marking guide.");
      return {
        type,
        id,
        title: `Marking guide: ${a.title}`,
        ownerId: g.updatedById,
        version: g.version,
        courseId: a.courseId,
        raw: g,
      };
    }
    case "rubric": {
      const a = await prisma.assignment.findUnique({ where: { id } });
      if (!a || !a.rubricCriteria) return fail(404, "This assignment has no rubric.");
      return {
        type,
        id,
        title: `Rubric: ${a.title}`,
        ownerId: a.createdById,
        version: h(a.rubricCriteria),
        courseId: a.courseId,
        raw: a,
      };
    }
    case "lesson": {
      const l = await prisma.lesson.findUnique({
        where: { id },
        include: { module: { select: { courseId: true } } },
      });
      if (!l) return fail(404, "Lesson not found.");
      return {
        type,
        id,
        title: l.title,
        ownerId: l.approvedById ? null : null,
        version: h([l.contentBody, l.contentUrl, l.blocks]),
        courseId: l.module?.courseId ?? null,
        raw: l,
      };
    }
    case "library_resource": {
      const r = await prisma.libraryResource.findUnique({ where: { id } });
      if (!r) return fail(404, "Library resource not found.");
      return {
        type,
        id,
        title: r.title,
        ownerId: null,
        version: h([r.fileUrl, r.externalUrl, r.content, r.licence]),
        courseId: null,
        raw: r,
      };
    }
    case "question": {
      const q = await prisma.question.findUnique({ where: { id } });
      if (!q) return fail(404, "Question not found.");
      return {
        type,
        id,
        title: q.prompt.slice(0, 80),
        ownerId: q.createdById,
        version: q.version,
        courseId: null,
        raw: q,
      };
    }
    case "assessment": {
      const a = await prisma.assessment.findUnique({ where: { id } });
      if (!a) return fail(404, "Assessment not found.");
      return {
        type,
        id,
        title: a.title,
        ownerId: null,
        version: h([a.totalMarks, a.durationMinutes, a.title]),
        courseId: a.courseId,
        raw: a,
      };
    }
    case "course": {
      const c = await prisma.course.findUnique({
        where: { id },
        select: { title: true, description: true, trainerId: true, publishedAt: true },
      });
      if (!c) return fail(404, "Course not found.");
      return {
        type,
        id,
        title: c.title,
        ownerId: null,
        version: h([c.title, c.description, c.publishedAt]),
        courseId: id,
        raw: c,
      };
    } // A35 FDB019 / EXT014
    case "policy": {
      const p = await prisma.policyDocument.findUnique({ where: { id } });
      if (!p) return fail(404, "Policy not found.");
      return {
        type,
        id,
        title: p.title,
        ownerId: null,
        version: p.version,
        courseId: null,
        raw: p,
      };
    }
    default:
      return fail(400, "Unknown kind of item to review.");
  }
}
export function kindOf(k: string): ReviewKind {
  if (!isKind(k)) return fail(400, "Unknown kind of review.");
  return k;
}
export async function reviewOf(id: string) {
  const r = await prisma.qaReview.findUnique({ where: { id } });
  return r ?? fail(404, "Review not found.");
}
export const latestReview = (kind: string, subjectType: string, subjectId: string) =>
  prisma.qaReview.findFirst({
    where: { kind, subjectType, subjectId, status: { in: ["approved", "changes_requested"] } },
    orderBy: { decidedAt: "desc" },
  });
/** Marks every decided review of a subject stale when the subject changes (called by the services that edit subjects). */
export async function markStale(subjectType: string, subjectId: string, newVersion: number) {
  const r = await prisma.qaReview.updateMany({
    where: {
      subjectType,
      subjectId,
      stale: false,
      status: { in: ["approved", "changes_requested"] },
      NOT: { subjectVersion: newVersion },
    },
    data: { stale: true },
  });
  return r.count;
}
export const kindLabel = (k: string) => (isKind(k) ? KINDS[k].label : k);
/** Writes a reviewer's decision. The kind services decide the outcome; this only stores it and guards who may. */
export async function storeDecision(
  reviewId: string,
  reviewerId: string,
  d: {
    outcome: "approved" | "changes_requested";
    checklist: Record<string, boolean> | null;
    findings?: unknown;
    note: string | null;
  },
) {
  const r = await reviewOf(reviewId);
  if (r.reviewerId !== reviewerId) fail(403, "This review is assigned to someone else.");
  if (r.status !== "assigned") fail(409, "This review has already been decided or withdrawn.");
  return prisma.qaReview.update({
    where: { id: reviewId },
    data: {
      status: d.outcome,
      outcome: d.outcome,
      checklist: (d.checklist ?? undefined) as object | undefined,
      findings: (d.findings ?? undefined) as object | undefined,
      note: d.note?.trim() || null,
      decidedAt: new Date(),
    },
  });
}

export const openThreadCount = (subjectType: string, subjectId: string) =>
  prisma.reviewComment.count({
    where: { subjectType, subjectId, parentId: null, resolvedAt: null },
  });
/** The one decision path every kind uses: checklist outcome, stale subject, accessibility findings and unresolved comment threads all decide whether "approved" is allowed. */
export async function decideReview(
  kind: ReviewKind,
  reviewId: string,
  reviewerId: string,
  input: {
    checklist: Record<string, boolean>;
    note: string | null;
    findings?: Finding[] | null;
    extraProblems?: string[];
  },
) {
  const r = await reviewOf(reviewId);
  if (r.kind !== kind) fail(409, `This is a ${kindLabel(r.kind)}, not a ${kindLabel(kind)}.`);
  const fp = findingsProblem(input.findings);
  if (fp) fail(400, fp);
  const subject = await loadSubject(r.subjectType, r.subjectId);
  if (isStale(r.subjectVersion, subject.version))
    fail(
      409,
      "The item changed after this review was assigned; ask for the review to be reassigned so it covers the current version.",
    );
  const o = reviewOutcome(kind, input.checklist, input.note, input.findings ?? null);
  if (o.problem) fail(400, o.problem);
  let outcome = o.outcome;
  if (
    kind === "accessibility" &&
    outcome === "approved" &&
    !canCloseAccessibility(input.findings ?? null).ok
  )
    outcome = "changes_requested";
  if (outcome === "approved" && input.extraProblems?.length)
    fail(409, `Fix this before approving: ${input.extraProblems[0]}`);
  if (outcome === "approved" && (await openThreadCount(r.subjectType, r.subjectId)) > 0)
    fail(409, "Resolve the open comment threads before approving.");
  const row = await storeDecision(reviewId, reviewerId, {
    outcome,
    checklist: input.checklist,
    findings: input.findings ?? null,
    note: input.note,
  });
  if (subject.ownerId && subject.ownerId !== reviewerId)
    await notify(
      subject.ownerId,
      `${kindLabel(kind)}: ${outcome.replace("_", " ")}`,
      `${subject.title}${input.note ? " — " + input.note.slice(0, 140) : ""}`,
    );
  return {
    review: row,
    subject: { type: subject.type, id: subject.id, title: subject.title },
    failedItems: o.failed,
  };
}
