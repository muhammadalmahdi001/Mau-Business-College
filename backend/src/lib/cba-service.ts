// A16 (CBA001–CBA035) — database side of competency-based practical assessment: building a checklist for an assessment
// and linking it to a programme competency, recording an assessment of a candidate (every attempt is kept), turning a
// competent outcome into a real competency record, and the candidate's own results, portfolio and history.
import { assessorAuthBlock } from "./assessor-authorization-service.js"; // A33 CBA017
import { mayAssess } from "./curriculum-map-rules.js"; // A31 CMP017
import { logCompetencyStatus } from "./competency-status-history.js"; // A31 CMP019
import { prisma } from "./prisma.js";
import { assessmentVisibleToStudent } from "./grade-visibility.js"; // A25
import { notifyOnce } from "./reminder-jobs.js"; // A25
import { practicalFeedbackNotice } from "./cba-rules.js"; // A25
import { canTeachCourse, canViewCourseAsStaff } from "./course-access.js";
import { assessmentGate } from "./grade-lock.js";
import { mergeAward } from "./curriculum-coverage.js";
import { reviewerMayReview } from "./curriculum-coverage-db.js";
import {
  buildPortfolio,
  candidateAttemptView,
  cleanCriteria,
  competencyHistory,
  competencyResultFor,
  criteriaChangeProblem,
  criteriaProblem,
  nextAttemptNo,
  scoreProblem,
  studentRubricView,
  submissionScoreFor,
  type CallInput,
  type CriterionInput,
  type HistoryEntry,
} from "./cba-rules.js";

export class CbaError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code?: string,
  ) {
    super(message);
  }
}
type Actor = { id: string; role: string };
const OVERRIDE_ROLES = new Set(["EXAMINATION_OFFICER", "SUPER_ADMIN"]);

const audit = (
  userId: string,
  action: string,
  entityType: string,
  entityId: string,
  metadata?: Record<string, unknown>,
) =>
  prisma.auditLog
    .create({
      data: { userId, action, entityType, entityId, metadata: metadata as object | undefined },
    })
    .catch(() => undefined);

async function assessmentFor(actor: Actor, assessmentId: string, write: boolean) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: {
      id: true,
      title: true,
      courseId: true,
      totalMarks: true,
      resultsPublished: true,
      resultVisibility: true,
      markingMode: true,
      answerKeyReleaseAt: true,
      closesAt: true,
      scheduledAt: true,
      durationMinutes: true,
      course: { select: { unit: { select: { programmeId: true } } } },
    },
  });
  if (!a) throw new CbaError("Assessment not found.", 404);
  const allowed =
    (await canTeachCourse(actor, a.courseId)) || (await canViewCourseAsStaff(actor, a.courseId));
  if (!allowed)
    throw new CbaError(
      write
        ? "You don't have permission to change this assessment's checklist."
        : "You don't have permission to view this checklist.",
      403,
    );
  if (write) {
    const gate = await assessmentGate(actor, assessmentId);
    if (!gate.ok) throw new CbaError(gate.message, gate.status, gate.code);
  }
  return a;
}

/** The programme an assessment's unit belongs to, so the trainer can pick one of its competencies. */
export async function assessmentProgramme(actor: Actor, assessmentId: string) {
  const a = await assessmentFor(actor, assessmentId, false);
  return { programmeId: a.course.unit.programmeId ?? null };
}

// ---- CBA001–003, 018: the checklist -------------------------------------------------------------------------------

export async function saveChecklist(
  actor: Actor,
  assessmentId: string,
  input: { criteria: CriterionInput[]; competencyId?: string | null; instructions?: string | null },
) {
  const a = await assessmentFor(actor, assessmentId, true);
  const problem = criteriaProblem(input.criteria);
  if (problem) throw new CbaError(problem, 400);
  const criteria = cleanCriteria(input.criteria);

  if (input.competencyId) {
    const c = await prisma.competency.findUnique({
      where: { id: input.competencyId },
      select: { programmeId: true },
    });
    if (!c) throw new CbaError("Competency not found.", 404);
    if (a.course.unit.programmeId && c.programmeId !== a.course.unit.programmeId)
      throw new CbaError(
        "That competency belongs to a different programme from this assessment's unit.",
        400,
        "PROGRAMME_MISMATCH",
      );
  }

  const existing = await prisma.practicalChecklist.findUnique({
    where: { assessmentId },
    include: { _count: { select: { results: true } } },
  });
  if (existing) {
    const locked = criteriaChangeProblem(
      existing._count.results,
      existing.criteria as { name: string; mandatory: boolean }[],
      criteria,
    );
    if (locked) throw new CbaError(locked, 409, "CHECKLIST_LOCKED");
  }
  const data = {
    criteria,
    competencyId:
      input.competencyId === undefined ? (existing?.competencyId ?? null) : input.competencyId,
    instructions:
      input.instructions === undefined
        ? (existing?.instructions ?? null)
        : input.instructions?.trim() || null,
  };
  const checklist = await prisma.practicalChecklist.upsert({
    where: { assessmentId },
    create: { assessmentId, createdById: actor.id, ...data },
    update: data,
  });
  await audit(
    actor.id,
    existing ? "PRACTICAL_CHECKLIST_UPDATED" : "PRACTICAL_CHECKLIST_CREATED",
    "PracticalChecklist",
    checklist.id,
    { assessmentId, criteria: criteria.length, competencyId: data.competencyId },
  );
  return { checklist, created: !existing };
}

export async function getChecklist(actor: Actor, assessmentId: string) {
  await assessmentFor(actor, assessmentId, false);
  const checklist = await prisma.practicalChecklist.findUnique({
    where: { assessmentId },
    include: { results: true, competency: { select: { id: true, name: true } } },
  });
  if (!checklist) throw new CbaError("No checklist has been built for this assessment yet.", 404);
  return checklist;
}

/** Evidence files a candidate has submitted that can be linked to a criterion (for the assessor's screen). */
export async function candidateEvidence(actor: Actor, assessmentId: string, submissionId: string) {
  await assessmentFor(actor, assessmentId, false);
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: { assessmentId: true, studentUserId: true },
  });
  if (!submission || submission.assessmentId !== assessmentId)
    throw new CbaError("That submission doesn't belong to this assessment.", 400);
  const student = await prisma.student.findUnique({
    where: { userId: submission.studentUserId },
    select: { id: true },
  });
  if (!student) return [];
  const evidence = await prisma.competencyEvidence.findMany({
    where: { studentId: student.id, fileAssetIds: { isEmpty: false } },
    select: { fileAssetIds: true },
  });
  const assets = await prisma.mediaAsset.findMany({
    where: { id: { in: evidence.flatMap((e) => e.fileAssetIds) } },
    select: { id: true, originalName: true, kind: true, mimeType: true, sizeBytes: true },
  });
  return assets.map((x) => ({
    assetId: x.id,
    name: x.originalName,
    kind: x.kind,
    mimeType: x.mimeType,
    sizeBytes: x.sizeBytes,
  }));
}

// ---- CBA006, 009, 012, 013, 016: assessing a candidate --------------------------------------------------------------

export async function assessCandidate(
  actor: Actor,
  assessmentId: string,
  input: {
    submissionId: string;
    criteriaCalls: CallInput[];
    feedback?: string;
    overrideLimit?: boolean;
  },
) {
  const a = await assessmentFor(actor, assessmentId, true);
  const checklist = await prisma.practicalChecklist.findUnique({ where: { assessmentId } });
  if (!checklist) throw new CbaError("No checklist has been built for this assessment yet.", 404);
  const submission = await prisma.submission.findUnique({
    where: { id: input.submissionId },
    select: { id: true, assessmentId: true, studentUserId: true },
  });
  if (!submission || submission.assessmentId !== assessmentId)
    throw new CbaError("That submission doesn't belong to this assessment.", 400);
  const student = await prisma.student.findUnique({
    where: { userId: submission.studentUserId },
    select: { id: true, programmeId: true },
  });

  const previous = await prisma.practicalChecklistAttempt.findMany({
    where: { submissionId: submission.id },
    select: { attemptNo: true },
  });
  const evidence = student
    ? await prisma.competencyEvidence.findMany({
        where: { studentId: student.id },
        select: { fileAssetIds: true },
      })
    : [];
  const owned = new Set(evidence.flatMap((e) => e.fileAssetIds));

  if (checklist.competencyId) {
    // A31 CMP017: when assessors are named for this competency, only they (or a manager) may sign it off
    const named = (
      await prisma.competencyAssessor.findMany({
        where: { competencyId: checklist.competencyId },
        select: { userId: true },
      })
    ).map((x) => x.userId);
    if (!mayAssess(named, actor.id, OVERRIDE_ROLES.has(actor.role)))
      throw new CbaError("You are not an assigned assessor for this competency.", 403);
  }
  if (checklist.competencyId) {
    const authBlock = await assessorAuthBlock(
      actor.id,
      checklist.competencyId,
      OVERRIDE_ROLES.has(actor.role),
    );
    if (authBlock) throw new CbaError(authBlock, 403);
  } // A33 CBA017
  const { problem, outcome } = scoreProblem(
    checklist.criteria as never,
    input.criteriaCalls,
    input.feedback,
    previous.length,
    {
      override: !!input.overrideLimit && OVERRIDE_ROLES.has(actor.role),
      ownedEvidence: owned,
    },
  );
  if (problem)
    throw new CbaError(
      problem.message,
      problem.status,
      problem.status === 409 ? "ATTEMPT_LIMIT" : undefined,
    );
  const attemptNo = nextAttemptNo(previous.map((p) => p.attemptNo));
  const feedback = input.feedback?.trim() || null;
  const calls = input.criteriaCalls.map((c) => ({
    name: c.name,
    competent: c.competent,
    ...(c.comment?.trim() ? { comment: c.comment.trim() } : {}),
    ...(c.evidenceAssetIds?.length ? { evidenceAssetIds: [...new Set(c.evidenceAssetIds)] } : {}),
  }));
  const evidenceIds = [...new Set(input.criteriaCalls.flatMap((c) => c.evidenceAssetIds ?? []))];

  const result = await prisma.$transaction(async (tx) => {
    const saved = await tx.practicalChecklistResult.upsert({
      where: { submissionId: submission.id },
      create: {
        checklistId: checklist.id,
        submissionId: submission.id,
        criteriaCalls: calls,
        overallOutcome: outcome!,
        assessedById: actor.id,
        feedback,
        attemptCount: attemptNo,
      },
      update: {
        criteriaCalls: calls,
        overallOutcome: outcome!,
        assessedById: actor.id,
        assessedAt: new Date(),
        feedback,
        attemptCount: attemptNo,
      },
    });
    await tx.practicalChecklistAttempt.create({
      data: {
        checklistId: checklist.id,
        submissionId: submission.id,
        attemptNo,
        criteriaCalls: calls,
        overallOutcome: outcome!,
        feedback,
        evidenceAssetIds: evidenceIds,
        assessedById: actor.id,
      },
    });
    // A CBET outcome is binary: full marks or zero on the submission, with the outcome and feedback carried alongside.
    await tx.submission.update({
      where: { id: submission.id },
      data: {
        score: submissionScoreFor(outcome!, a.totalMarks),
        gradedAt: new Date(),
        gradedById: actor.id,
        competencyResult: competencyResultFor(outcome!),
        ...(feedback ? { feedback } : {}),
      },
    });
    // A competent outcome on a checklist linked to a competency becomes a real, trainer-verified competency record.
    let recorded: string | null = null;
    if (outcome === "competent" && checklist.competencyId && student) {
      const rec = await tx.competencyRecord.findFirst({
        where: { studentId: student.id, competencyId: checklist.competencyId },
        orderBy: { createdAt: "desc" },
      });
      const level = mergeAward(rec?.level, "competent");
      const summary = `Competent in practical assessment "${a.title}"${attemptNo > 1 ? ` (attempt ${attemptNo})` : ""}.`;
      if (rec)
        await tx.competencyRecord.update({
          where: { id: rec.id },
          data: {
            level,
            trainerVerifiedById: actor.id,
            achievedAt: rec.achievedAt ?? new Date(),
            evidenceSummary: rec.evidenceSummary ?? summary,
          },
        });
      else
        await tx.competencyRecord.create({
          data: {
            studentId: student.id,
            competencyId: checklist.competencyId,
            level,
            trainerVerifiedById: actor.id,
            achievedAt: new Date(),
            evidenceSummary: summary,
          },
        });
      await logCompetencyStatus(tx, {
        studentId: student.id,
        competencyId: checklist.competencyId,
        from: rec?.level,
        to: level,
        by: actor.id,
        reason: "Practical checklist competent",
      }); // A31 CMP019
      recorded = checklist.competencyId;
    }
    return { saved, recorded };
  });
  // A25 (SKL015): tell the student feedback is waiting. No outcome or mark in the text, and nothing is sent while results are held.
  const visible = assessmentVisibleToStudent({
    resultsPublished: a.resultsPublished,
    resultVisibility: a.resultVisibility ?? null,
    markingMode: a.markingMode ?? null,
    answerKeyReleaseAt: a.answerKeyReleaseAt ?? null,
    closesAt: a.closesAt ?? null,
    scheduledAt: a.scheduledAt ?? null,
    durationMinutes: a.durationMinutes ?? null,
  });
  const notice = practicalFeedbackNotice(
    a.title,
    attemptNo,
    !!feedback || calls.some((c) => "comment" in c),
    visible,
  );
  if (notice)
    await notifyOnce([{ userId: submission.studentUserId, ...notice }], "assessments", 1).catch(
      () => undefined,
    );
  await audit(
    actor.id,
    attemptNo > 1 ? "PRACTICAL_REASSESSED" : "PRACTICAL_ASSESSED",
    "PracticalChecklistResult",
    result.saved.id,
    {
      assessmentId,
      submissionId: submission.id,
      attemptNo,
      outcome,
      competencyRecorded: result.recorded,
    },
  );
  return { ...result.saved, attemptNo, competencyRecorded: result.recorded !== null };
}

/** All attempts for one candidate on one assessment (assessor view). */
export async function attemptsFor(actor: Actor, assessmentId: string, submissionId: string) {
  await assessmentFor(actor, assessmentId, false);
  return prisma.practicalChecklistAttempt.findMany({
    where: { submissionId, checklist: { assessmentId } },
    orderBy: { attemptNo: "asc" },
  });
}

// ---- the candidate's own side: CBA012, 026, 027 -------------------------------------------------------------------

/** Practical assessments the signed-in student has been assessed on, with each attempt's outcome and what is still to demonstrate. */
export async function myPracticalResults(userId: string) {
  const subs = await prisma.submission.findMany({
    where: { studentUserId: userId, assessment: { practicalChecklist: { isNot: null } } },
    select: {
      id: true,
      assessment: {
        select: {
          id: true,
          title: true,
          resultsPublished: true,
          resultVisibility: true,
          markingMode: true,
          answerKeyReleaseAt: true,
          closesAt: true,
          scheduledAt: true,
          durationMinutes: true,
          practicalChecklist: { select: { competency: { select: { name: true } } } },
        },
      },
    },
  });
  // A25 (SKL015): an outcome is a mark, so it follows the same visibility rule as /me/results (published, and not held by the assessment's own settings).
  const now = new Date();
  const shown = subs.filter((s) => s.assessment && assessmentVisibleToStudent(s.assessment, now));
  if (!shown.length) return [];
  const attempts = await prisma.practicalChecklistAttempt.findMany({
    where: { submissionId: { in: shown.map((s) => s.id) } },
    orderBy: { attemptNo: "asc" },
  });
  return shown
    .map((s) => ({
      assessmentId: s.assessment!.id,
      assessment: s.assessment!.title,
      competency: s.assessment!.practicalChecklist?.competency?.name ?? null,
      ...candidateAttemptView(
        attempts
          .filter((a) => a.submissionId === s.id)
          .map((a) => ({
            attemptNo: a.attemptNo,
            overallOutcome: a.overallOutcome,
            feedback: a.feedback,
            assessedAt: a.assessedAt,
            criteriaCalls: a.criteriaCalls as unknown as CallInput[],
          })),
      ),
    }))
    .filter((r) => r.attempts.length > 0);
}

async function portfolioFacts(studentId: string) {
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: {
      id: true,
      userId: true,
      fullName: true,
      studentNumber: true,
      programme: { select: { name: true } },
    },
  });
  if (!student) throw new CbaError("Student not found.", 404);
  const practicalSubs = await prisma.submission.findMany({
    where: { studentUserId: student.userId, assessment: { practicalChecklist: { isNot: null } } },
    select: { id: true },
  });
  const [records, evidence, attempts] = await Promise.all([
    prisma.competencyRecord.findMany({
      where: { studentId },
      include: { competency: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.competencyEvidence.findMany({
      where: { studentId },
      include: { competency: { select: { name: true } } },
      orderBy: { submittedAt: "asc" },
    }),
    prisma.practicalChecklistAttempt.findMany({
      where: { submissionId: { in: practicalSubs.map((x) => x.id) } },
      include: {
        checklist: {
          select: {
            assessment: { select: { title: true } },
            competency: { select: { name: true } },
          },
        },
      },
      orderBy: { assessedAt: "asc" },
    }),
  ]);
  // A25 (STU032): approved digital-portfolio items that are tied to a competency
  const items = await prisma.portfolioItem.findMany({
    where: { studentId, reviewStatus: "approved", competencyId: { not: null } },
    select: {
      id: true,
      title: true,
      reviewStatus: true,
      reviewedAt: true,
      fileAssetIds: true,
      competencyId: true,
    },
    orderBy: { reviewedAt: "asc" },
  });
  // PortfolioItem has no competency/verifications relation fields, so the names and verification counts are fetched separately.
  const comps = new Map(
    (
      await prisma.competency.findMany({
        where: { id: { in: items.flatMap((i) => (i.competencyId ? [i.competencyId] : [])) } },
        select: { id: true, name: true },
      })
    ).map((c) => [c.id, c.name]),
  );
  const verifs = new Map(
    (
      await prisma.portfolioVerification.groupBy({
        by: ["itemId"],
        where: { itemId: { in: items.map((i) => i.id) } },
        _count: { _all: true },
        orderBy: { itemId: "asc" },
      })
    ).map((v) => [v.itemId, v._count._all]),
  );
  const portfolioItems = items
    .filter((i) => i.competencyId && comps.has(i.competencyId))
    .map((i) => ({
      competency: comps.get(i.competencyId!)!,
      title: i.title,
      reviewStatus: i.reviewStatus,
      reviewedAt: i.reviewedAt,
      files: i.fileAssetIds.length,
      verifications: verifs.get(i.id) ?? 0,
    }));
  const assets = await prisma.mediaAsset.findMany({
    where: { id: { in: evidence.flatMap((e) => e.fileAssetIds) } },
    select: { id: true, originalName: true, kind: true, sizeBytes: true },
  });
  const asset = new Map(assets.map((x) => [x.id, x]));
  return { student, records, evidence, attempts, asset, portfolioItems };
}

export async function evidencePortfolio(studentId: string) {
  const { student, records, evidence, attempts, asset, portfolioItems } =
    await portfolioFacts(studentId);
  return buildPortfolio({
    portfolioItems,
    student: {
      fullName: student.fullName,
      studentNumber: student.studentNumber,
      programme: student.programme?.name ?? "",
    },
    records: records.map((r) => ({
      competency: r.competency.name,
      level: r.level,
      achievedAt: r.achievedAt,
      trainerVerified: !!r.trainerVerifiedById,
      industryVerified: !!r.industryVerifiedByEmployerId,
      summary: r.evidenceSummary,
    })),
    evidence: evidence.map((e) => ({
      competency: e.competency.name,
      description: e.description,
      status: e.status,
      submittedAt: e.submittedAt,
      reviewNote: e.reviewNote,
      files: e.fileAssetIds
        .map((id) => asset.get(id))
        .filter((x): x is NonNullable<typeof x> => !!x)
        .map((x) => ({ name: x.originalName, kind: x.kind, sizeBytes: x.sizeBytes })),
    })),
    assessments: attempts.map((a) => ({
      competency: a.checklist.competency?.name ?? null,
      assessment: a.checklist.assessment.title,
      attemptNo: a.attemptNo,
      outcome: a.overallOutcome,
      assessedAt: a.assessedAt,
    })),
  });
}

export async function portfolioForStaff(actor: Actor, studentId: string) {
  if (!(await reviewerMayReview(actor, studentId)))
    throw new CbaError("This student is not on one of your units.", 403, "NOT_YOUR_STUDENT");
  return evidencePortfolio(studentId);
}

export async function historyFor(studentId: string, competencyName?: string) {
  const { records, evidence, attempts } = await portfolioFacts(studentId);
  const entries: HistoryEntry[] = [
    ...evidence
      .filter((e) => e.status !== "pending" && e.reviewedAt)
      .map((e) => ({
        at: e.reviewedAt as Date,
        kind: "evidence" as const,
        competency: e.competency.name,
        text: `Evidence ${e.status}${e.reviewNote ? `: ${e.reviewNote}` : ""}`,
      })),
    ...attempts.map((a) => ({
      at: a.assessedAt,
      kind: "practical" as const,
      competency: a.checklist.competency?.name ?? "Unlinked assessment",
      text: `${a.checklist.assessment.title}, attempt ${a.attemptNo}: ${a.overallOutcome === "competent" ? "competent" : "not yet competent"}`,
    })),
    ...records
      .filter((r) => r.achievedAt)
      .map((r) => ({
        at: r.achievedAt as Date,
        kind: "signoff" as const,
        competency: r.competency.name,
        text: `Signed off as ${r.level}${r.industryVerifiedByEmployerId ? " (industry verified)" : ""}`,
      })),
  ];
  return competencyHistory(
    competencyName ? entries.filter((e) => e.competency === competencyName) : entries,
  );
}

export async function studentIdForUser(userId: string): Promise<string | null> {
  return (await prisma.student.findUnique({ where: { userId }, select: { id: true } }))?.id ?? null;
}

/** A29 (CBA019): the rubric of every published practical task in the courses I am enrolled on, readable before I am assessed. */
export async function myPracticalRubrics(userId: string) {
  const student = await prisma.student.findUnique({ where: { userId }, select: { id: true } });
  if (!student) throw new CbaError("No student record for this account.", 404);
  const enrols = await prisma.enrollment.findMany({
    where: { studentId: student.id, courseId: { not: null }, status: { not: "withdrawn" } },
    select: { courseId: true },
  });
  const courseIds = [...new Set(enrols.map((e) => e.courseId).filter((c): c is string => !!c))];
  if (!courseIds.length) return [];
  const list = await prisma.assessment.findMany({
    where: {
      courseId: { in: courseIds },
      type: "PRACTICAL",
      isDraft: false,
      practicalChecklist: { isNot: null },
    },
    select: {
      id: true,
      title: true,
      course: { select: { title: true } },
      practicalChecklist: {
        select: { criteria: true, instructions: true, competency: { select: { name: true } } },
      },
    },
    orderBy: { title: "asc" },
    take: 100,
  });
  return list.flatMap((a) =>
    a.practicalChecklist
      ? [
          studentRubricView({
            assessmentId: a.id,
            title: a.title,
            courseTitle: a.course.title,
            instructions: a.practicalChecklist.instructions,
            competency: a.practicalChecklist.competency?.name ?? null,
            criteria: a.practicalChecklist.criteria as unknown as {
              name: string;
              mandatory: boolean;
              description?: string;
              competentWhen?: string;
              notYetWhen?: string;
            }[],
          }),
        ]
      : [],
  );
}
