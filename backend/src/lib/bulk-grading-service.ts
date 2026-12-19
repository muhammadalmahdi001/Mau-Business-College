// A34 TRN021 — bulk grading: give one score (and feedback) to the selected submissions of a plain-score assignment. A preview shows who would be graded or skipped and the effect of late penalties; applying writes through the same fields as single grading, with a mark row and an audit entry per submission. Assistants can't grade.
import { prisma } from "./prisma.js";
import {
  bulkGradePlan,
  bulkOptionsProblem,
  coTrainerCan,
  MAX_BULK,
  type BulkOpts,
} from "./a34-trn-rules.js";
import { audit, fail, notify, teachingAssignment, trainerOf } from "./a34-kit.js";

type Actor = { id: string; role: string };
async function load(assignmentId: string, submissionIds: string[], actor: Actor) {
  if (!submissionIds.length) fail(400, "Select at least one submission.");
  if (submissionIds.length > MAX_BULK) fail(400, `At most ${MAX_BULK} submissions at a time.`);
  const a = await teachingAssignment(actor, assignmentId);
  if (actor.role === "TRAINER") {
    const tid = await trainerOf(actor.id);
    const co = tid
      ? await prisma.courseTrainer.findUnique({
          where: { courseId_trainerId: { courseId: a.courseId, trainerId: tid } },
          select: { role: true },
        })
      : null;
    if (co && !coTrainerCan(co.role, "grade"))
      fail(403, "An assistant trainer can't grade; ask the lead or a co-trainer.");
  }
  const subs = await prisma.submission.findMany({
    where: { id: { in: submissionIds }, assignmentId },
    select: {
      id: true,
      studentUserId: true,
      score: true,
      isLate: true,
      latePenaltyPct: true,
      isDraft: true,
      gradedAt: true,
      groupId: true,
      submittedAt: true,
    },
  });
  const missing = submissionIds.filter((id) => !subs.some((s) => s.id === id));
  if (missing.length)
    fail(404, `${missing.length} selected submission(s) don't belong to this assignment.`);
  return { a, subs: subs.map((s) => ({ ...s, submitted: !!s.submittedAt })) };
}
const optsOf = (
  a: { totalMarks: number; lateMode: string; rubricCriteria: unknown; competencyBased: boolean },
  i: { score: number; overwrite?: boolean; waiveLatePenalty?: boolean },
): BulkOpts => ({
  score: i.score,
  totalMarks: a.totalMarks,
  lateMode: a.lateMode,
  overwrite: !!i.overwrite,
  waiveLatePenalty: !!i.waiveLatePenalty,
  rubric: !!a.rubricCriteria,
  competency: !!a.competencyBased,
});
export async function previewBulkGrade(
  assignmentId: string,
  input: {
    submissionIds: string[];
    score: number;
    overwrite?: boolean;
    waiveLatePenalty?: boolean;
  },
  actor: Actor,
) {
  const { a, subs } = await load(assignmentId, input.submissionIds, actor);
  const o = optsOf(a as never, input);
  const bad = bulkOptionsProblem(o);
  if (bad) fail(400, bad);
  return { assignment: a.title, totalMarks: a.totalMarks, ...bulkGradePlan(subs, o) };
}
export async function applyBulkGrade(
  assignmentId: string,
  input: {
    submissionIds: string[];
    score: number;
    feedback?: string | null;
    overwrite?: boolean;
    waiveLatePenalty?: boolean;
  },
  actor: Actor,
) {
  const { a, subs } = await load(assignmentId, input.submissionIds, actor);
  const o = optsOf(a as never, input);
  const bad = bulkOptionsProblem(o);
  if (bad) fail(400, bad);
  const plan = bulkGradePlan(subs, o);
  const now = new Date();
  const done: string[] = [];
  for (const r of plan.rows.filter((x) => x.action === "grade")) {
    const sub = subs.find((s) => s.id === r.id)!;
    const ids = sub.groupId
      ? (
          await prisma.submission.findMany({
            where: { assignmentId, groupId: sub.groupId },
            select: { id: true },
          })
        ).map((s) => s.id)
      : [sub.id];
    await prisma.$transaction([
      prisma.submission.updateMany({
        where: { id: { in: ids } },
        data: {
          score: r.after!,
          rawScore: input.score,
          latePenaltyPct: r.penaltyPct || null,
          ...(input.feedback ? { feedback: input.feedback.trim() } : {}),
          gradedById: actor.id,
          gradedAt: now,
          needsRegrade: false,
        },
      }),
      prisma.submissionMark.upsert({
        where: { submissionId_markerNumber: { submissionId: sub.id, markerNumber: 1 } },
        update: { markerId: actor.id, score: r.after!, feedback: input.feedback?.trim() || null },
        create: {
          submissionId: sub.id,
          markerId: actor.id,
          markerNumber: 1,
          score: r.after!,
          feedback: input.feedback?.trim() || null,
        },
      }),
    ]);
    await audit(actor.id, "ASSIGNMENT_BULK_GRADED", "Submission", sub.id, {
      assignmentId,
      before: r.before,
      after: r.after,
      penaltyPct: r.penaltyPct,
    });
    done.push(r.studentUserId);
  }
  const visible =
    !(a as { holdGrades?: boolean }).holdGrades &&
    !!(a as { gradesReleasedAt?: Date | null }).gradesReleasedAt;
  if (visible)
    for (const u of new Set(done))
      await notify(
        u,
        `Assignment graded: ${a.title}`,
        `Your result for "${a.title}" is available.`,
      );
  return {
    graded: plan.willGrade,
    skipped: plan.willSkip,
    skippedReasons: plan.rows
      .filter((r) => r.action === "skip")
      .map((r) => ({ id: r.id, reason: r.reason })),
    notified: visible ? new Set(done).size : 0,
  };
}
