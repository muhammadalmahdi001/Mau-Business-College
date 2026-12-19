// A6b (CMP003, CMP005, CMP009, CMP014, CMP016, CMP023–CMP028, CMP033) — database side of curriculum coverage and the
// competency write paths. Rules and arithmetic live in curriculum-coverage.ts.
import { logCompetencyStatus } from "./competency-status-history.js"; // A31 CMP019
import { prisma } from "./prisma.js";
import { getPassMarkPercent } from "./settings.js";
import { REVIEW_ANY_STUDENT, mayReviewStudent } from "./evidence-rules.js";
import { teachingCourseFilter, trainerIdForUser } from "./course-access.js";
import {
  cohortGaps,
  competencyCompletion,
  competencyNameProblem,
  evidenceSufficiency,
  mergeAward,
  outcomeAttainment,
  programmeCoverage,
  reviewProblem,
  scopedUnitMapping,
  unitCoverage,
  unitsOutsideProgramme,
  type RecordFact,
  type UnitFacts,
} from "./curriculum-coverage.js";

export class CurriculumError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code?: string,
  ) {
    super(message);
  }
}
type Actor = { id: string; role: string };

const audit = (
  userId: string,
  action: string,
  entityType: string,
  entityId: string,
  metadata?: Record<string, unknown>,
) =>
  prisma.auditLog.create({
    data: { userId, action, entityType, entityId, metadata: metadata as object | undefined },
  });

/** Unit ids a trainer teaches (via courses they lead or co-teach). */
export async function taughtUnitIds(userId: string): Promise<Set<string>> {
  const trainerId = await trainerIdForUser(userId);
  if (!trainerId) return new Set();
  const courses = await prisma.course.findMany({
    where: { archivedAt: null, ...teachingCourseFilter(trainerId) },
    select: { unitId: true },
  });
  return new Set(courses.map((c) => c.unitId));
}

// ----- coverage reports -------------------------------------------------------

async function unitFacts(unitIds: string[]): Promise<UnitFacts[]> {
  const units = await prisma.unit.findMany({
    where: { id: { in: unitIds } },
    select: {
      id: true,
      code: true,
      title: true,
      formalLearningOutcomes: {
        select: {
          id: true,
          code: true,
          description: true,
          _count: { select: { questions: true } },
        },
        orderBy: { code: "asc" },
      },
      unitCompetencies: { select: { competencyId: true } },
      courses: { select: { id: true, assessments: { select: { id: true } } } },
    },
  });
  return units.map((u) => ({
    id: u.id,
    code: u.code,
    title: u.title,
    outcomes: u.formalLearningOutcomes.map((o) => ({
      id: o.id,
      code: o.code,
      description: o.description,
      assessedQuestionCount: o._count.questions,
    })),
    competencyIds: u.unitCompetencies.map((m) => m.competencyId),
    courseCount: u.courses.length,
    assessmentCount: u.courses.reduce((s, c) => s + c.assessments.length, 0),
  }));
}

export async function programmeCoverageReport(programmeId: string) {
  const programme = await prisma.programme.findUnique({
    where: { id: programmeId },
    select: { id: true, name: true, version: true },
  });
  if (!programme) throw new CurriculumError("Programme not found.", 404);
  const [units, competencies] = await Promise.all([
    prisma.unit.findMany({ where: { programmeId }, select: { id: true } }),
    prisma.competency.findMany({
      where: { programmeId },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  return { programme, ...programmeCoverage(await unitFacts(units.map((u) => u.id)), competencies) };
}

export async function unitCoverageReport(unitId: string) {
  const [facts] = await unitFacts([unitId]);
  if (!facts) throw new CurriculumError("Unit not found.", 404);
  const competencies = await prisma.unitCompetency.findMany({
    where: { unitId },
    select: { competency: { select: { id: true, name: true } } },
  });
  return { ...unitCoverage(facts), competencies: competencies.map((c) => c.competency) };
}

async function cohort(programmeId: string): Promise<Set<string>> {
  const students = await prisma.student.findMany({
    where: { programmeId, academicStatus: "ACTIVE" },
    select: { id: true },
  });
  return new Set(students.map((s) => s.id));
}

const toFacts = (
  rs: {
    studentId: string;
    competencyId: string;
    level: string;
    trainerVerifiedById: string | null;
    industryVerifiedByEmployerId: string | null;
  }[],
): RecordFact[] =>
  rs.map((r) => ({
    studentId: r.studentId,
    competencyId: r.competencyId,
    level: r.level,
    trainerVerified: !!r.trainerVerifiedById,
    industryVerified: !!r.industryVerifiedByEmployerId,
  }));

export async function competencyCompletionReport(programmeId: string, gapThreshold = 50) {
  const [competencies, students] = await Promise.all([
    prisma.competency.findMany({
      where: { programmeId },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    cohort(programmeId),
  ]);
  const records = await prisma.competencyRecord.findMany({
    where: {
      competencyId: { in: competencies.map((c) => c.id) },
      studentId: { in: [...students] },
    },
    select: {
      studentId: true,
      competencyId: true,
      level: true,
      trainerVerifiedById: true,
      industryVerifiedByEmployerId: true,
    },
  });
  const completion = competencyCompletion(competencies, toFacts(records), students);
  const coverage = await programmeCoverageReport(programmeId);
  return {
    cohort: students.size,
    completion,
    gaps: cohortGaps(coverage, completion, gapThreshold),
  };
}

export async function evidenceSufficiencyReport(programmeId: string, minEvidence = 1) {
  const competencies = await prisma.competency.findMany({
    where: { programmeId },
    select: { id: true, name: true },
  });
  const ids = competencies.map((c) => c.id);
  const [records, evidence] = await Promise.all([
    prisma.competencyRecord.findMany({
      where: { competencyId: { in: ids }, student: { programmeId } },
      select: {
        studentId: true,
        competencyId: true,
        level: true,
        trainerVerifiedById: true,
        industryVerifiedByEmployerId: true,
        student: { select: { fullName: true } },
      },
    }),
    prisma.competencyEvidence.groupBy({
      by: ["studentId", "competencyId", "status"],
      where: { competencyId: { in: ids } },
      _count: { _all: true },
    }),
  ]);
  const name = new Map(competencies.map((c) => [c.id, c.name]));
  const count = (s: string, c: string, status: string) =>
    evidence.find((e) => e.studentId === s && e.competencyId === c && e.status === status)?._count
      ._all ?? 0;
  const best = new Map<string, (typeof records)[number]>();
  for (const r of records) {
    const k = `${r.studentId}|${r.competencyId}`;
    const cur = best.get(k);
    if (!cur || r.level === "advanced" || (r.level === "competent" && cur.level === "developing"))
      best.set(k, r);
  }
  const rows = evidenceSufficiency(
    [...best.values()].map((r) => ({
      studentId: r.studentId,
      studentName: r.student.fullName,
      competencyId: r.competencyId,
      competencyName: name.get(r.competencyId) ?? "",
      level: r.level,
      trainerVerified: !!r.trainerVerifiedById,
      industryVerified: !!r.industryVerifiedByEmployerId,
      acceptedEvidence: count(r.studentId, r.competencyId, "accepted"),
      pendingEvidence: count(r.studentId, r.competencyId, "pending"),
    })),
    minEvidence,
  );
  return {
    minEvidence,
    reviewed: rows.length,
    insufficient: rows.filter((r) => !r.sufficient).length,
    rows: rows.sort((a, b) => Number(a.sufficient) - Number(b.sufficient)),
  };
}

export async function outcomeAttainmentReport(unitId: string) {
  const outcomes = await prisma.learningOutcome.findMany({
    where: { unitId },
    select: { id: true, code: true, description: true, level: true },
    orderBy: { code: "asc" },
  });
  const responses = await prisma.questionResponse.findMany({
    where: {
      question: { learningOutcomeId: { in: outcomes.map((o) => o.id) } },
      submission: { assessmentId: { not: null } },
    },
    select: {
      marksAwarded: true,
      isCorrect: true,
      question: { select: { marks: true, learningOutcomeId: true } },
      submission: { select: { studentUserId: true } },
    },
  });
  const passPercent = await getPassMarkPercent();
  const rows = outcomeAttainment(
    outcomes.map((o) => o.id),
    responses.map((r) => ({
      studentId: r.submission.studentUserId,
      outcomeId: r.question.learningOutcomeId!,
      questionMarks: r.question.marks,
      marksAwarded: r.marksAwarded,
      isCorrect: r.isCorrect,
    })),
    passPercent,
  );
  return { passPercent, outcomes: outcomes.map((o, i) => ({ ...o, ...rows[i] })) };
}

// ----- competency framework (CMP005) -----------------------------------------

export async function createCompetency(
  actor: Actor,
  input: { programmeId: string; name: string; description?: string },
) {
  const programme = await prisma.programme.findUnique({
    where: { id: input.programmeId },
    select: { id: true },
  });
  if (!programme) throw new CurriculumError("Programme not found.", 404);
  const siblings = await prisma.competency.findMany({
    where: { programmeId: input.programmeId },
    select: { name: true },
  });
  const problem = competencyNameProblem(
    input.name,
    siblings.map((s) => s.name),
  );
  if (problem) throw new CurriculumError(problem, 409, "DUPLICATE");
  const c = await prisma.competency.create({
    data: {
      programmeId: input.programmeId,
      name: input.name.trim(),
      description: input.description?.trim() || null,
    },
  });
  await audit(actor.id, "COMPETENCY_CREATED", "Competency", c.id);
  return c;
}

export async function updateCompetency(
  actor: Actor,
  id: string,
  input: { name?: string; description?: string | null },
) {
  const existing = await prisma.competency.findUnique({ where: { id } });
  if (!existing) throw new CurriculumError("Competency not found.", 404);
  if (input.name !== undefined) {
    const siblings = await prisma.competency.findMany({
      where: { programmeId: existing.programmeId, id: { not: id } },
      select: { name: true },
    });
    const problem = competencyNameProblem(
      input.name,
      siblings.map((s) => s.name),
    );
    if (problem) throw new CurriculumError(problem, 409, "DUPLICATE");
  }
  const c = await prisma.competency.update({
    where: { id },
    data: {
      ...(input.name !== undefined && { name: input.name.trim() }),
      ...(input.description !== undefined && { description: input.description?.trim() || null }),
    },
  });
  await audit(actor.id, "COMPETENCY_UPDATED", "Competency", id, { fields: Object.keys(input) });
  return c;
}

/** A competency with student records, evidence, questions or microcredentials is part of the academic record and cannot be deleted. */
export async function deleteCompetency(actor: Actor, id: string) {
  const c = await prisma.competency.findUnique({ where: { id }, select: { id: true, name: true } });
  if (!c) throw new CurriculumError("Competency not found.", 404);
  const [records, evidence, questions, micro] = await Promise.all([
    prisma.competencyRecord.count({ where: { competencyId: id } }),
    prisma.competencyEvidence.count({ where: { competencyId: id } }),
    prisma.question.count({ where: { competencyId: id } }),
    prisma.microcredential.count({ where: { competencyId: id } }),
  ]);
  const used = [
    [records, "student record"],
    [evidence, "evidence submission"],
    [questions, "question"],
    [micro, "microcredential"],
  ]
    .filter(([n]) => (n as number) > 0)
    .map(([n, l]) => `${n} ${l}${n === 1 ? "" : "s"}`);
  if (used.length)
    throw new CurriculumError(
      `This competency cannot be deleted because it has ${used.join(", ")}.`,
      409,
      "IN_USE",
    );
  await prisma.$transaction([
    prisma.unitCompetency.deleteMany({ where: { competencyId: id } }),
    prisma.competency.delete({ where: { id } }),
  ]);
  await audit(actor.id, "COMPETENCY_DELETED", "Competency", id, { name: c.name });
}

// ----- unit ↔ competency mapping (CMP003) --------------------------------------

export async function mapUnits(actor: Actor, competencyId: string, unitIds: string[]) {
  const competency = await prisma.competency.findUnique({ where: { id: competencyId } });
  if (!competency) throw new CurriculumError("Competency not found.", 404);
  const wanted = [...new Set(unitIds)];
  const units = await prisma.unit.findMany({
    where: { id: { in: wanted } },
    select: { id: true, programmeId: true },
  });
  const known = new Map(units.map((u) => [u.id, u.programmeId]));
  const missing = wanted.filter((id) => !known.has(id));
  if (missing.length) throw new CurriculumError(`${missing.length} unit(s) do not exist.`, 400);
  if (unitsOutsideProgramme(wanted, known, competency.programmeId).length)
    throw new CurriculumError(
      "Only units of this competency's own programme can be mapped to it.",
      400,
      "PROGRAMME_MISMATCH",
    );

  const current = (
    await prisma.unitCompetency.findMany({ where: { competencyId }, select: { unitId: true } })
  ).map((m) => m.unitId);
  const allowed = actor.role === "TRAINER" ? await taughtUnitIds(actor.id) : null;
  const { next, rejected } = scopedUnitMapping(current, wanted, allowed);
  if (rejected.length)
    throw new CurriculumError("You can only map units you teach.", 403, "NOT_YOUR_UNIT");

  const toAdd = next.filter((id) => !current.includes(id));
  const toRemove = current.filter((id) => !next.includes(id));
  await prisma.$transaction([
    prisma.unitCompetency.deleteMany({ where: { competencyId, unitId: { in: toRemove } } }),
    ...(toAdd.length
      ? [
          prisma.unitCompetency.createMany({
            data: toAdd.map((unitId) => ({ unitId, competencyId, mappedById: actor.id })),
            skipDuplicates: true,
          }),
        ]
      : []),
  ]);
  if (toAdd.length || toRemove.length)
    await audit(actor.id, "COMPETENCY_UNITS_MAPPED", "Competency", competencyId, {
      added: toAdd,
      removed: toRemove,
    });
  return prisma.competency.findUnique({
    where: { id: competencyId },
    include: {
      unitCompetencies: { include: { unit: { select: { id: true, title: true, code: true } } } },
    },
  });
}

// ----- records, evidence (CMP009, CMP014, CMP016) --------------------------------

export async function recordCompetency(
  actor: Actor,
  input: {
    studentId: string;
    competencyId: string;
    level: string;
    evidenceSummary?: string;
    assessmentScore?: number;
  },
) {
  const [student, competency] = await Promise.all([
    prisma.student.findUnique({
      where: { id: input.studentId },
      select: { id: true, programmeId: true, userId: true },
    }),
    prisma.competency.findUnique({
      where: { id: input.competencyId },
      select: { id: true, programmeId: true, name: true },
    }),
  ]);
  if (!student) throw new CurriculumError("Student not found.", 404);
  if (!competency) throw new CurriculumError("Competency not found.", 404);
  if (student.programmeId !== competency.programmeId)
    throw new CurriculumError(
      "That competency belongs to a different programme from the student's.",
      400,
      "PROGRAMME_MISMATCH",
    );
  if (input.level === "auto") {
    // A38 CMP031: grading scale decides the level from the score
    if (input.assessmentScore === undefined)
      throw new CurriculumError(
        "Give the assessment score so the grading scale can pick the level.",
        400,
        "SCORE_REQUIRED",
      );
    input = {
      ...input,
      level: await (await import("./competency-scale-service.js")).levelFor(input.assessmentScore),
    };
  }
  if (input.level !== "developing") {
    // A38 CMP013: prerequisite competencies must be reached first (only where prerequisites were defined)
    const blocked = await (
      await import("./competency-prerequisite-service.js")
    ).unmet(student.id, competency.id);
    if (blocked.length)
      throw new CurriculumError(
        `Prerequisite competencies not yet reached: ${blocked.map((b) => b.name).join(", ")}.`,
        409,
        "PREREQUISITE_UNMET",
      );
  }
  // One record per student per competency: a later sign-off updates it (the trainer may deliberately move it either way).
  const existing = await prisma.competencyRecord.findFirst({
    where: { studentId: student.id, competencyId: competency.id },
    orderBy: { createdAt: "desc" },
  });
  const achieved = input.level !== "developing";
  const data = {
    level: input.level,
    evidenceSummary: input.evidenceSummary ?? existing?.evidenceSummary ?? null,
    assessmentScore: input.assessmentScore ?? existing?.assessmentScore ?? null,
    trainerVerifiedById: actor.id,
    achievedAt: achieved ? (existing?.achievedAt ?? new Date()) : null,
  };
  const record = existing
    ? await prisma.competencyRecord.update({ where: { id: existing.id }, data })
    : await prisma.competencyRecord.create({
        data: { studentId: student.id, competencyId: competency.id, ...data },
      });
  await logCompetencyStatus(prisma, {
    studentId: student.id,
    competencyId: competency.id,
    from: existing?.level,
    to: input.level,
    by: actor.id,
  }); // A31 CMP019
  await audit(
    actor.id,
    existing ? "COMPETENCY_RECORD_UPDATED" : "COMPETENCY_RECORD_CREATED",
    "CompetencyRecord",
    record.id,
    { level: input.level, previous: existing?.level },
  );
  // A23 (TRN033): tell the student when their competency level changes (not when a sign-off repeats the same level).
  if (existing?.level !== input.level) {
    await prisma.notification
      .create({
        data: {
          userId: student.userId,
          channel: "in_app",
          sentAt: new Date(),
          title: `Competency updated: ${competency.name}`.slice(0, 120),
          body: `A trainer recorded your level as ${input.level}. See your Competency Passport.`,
        },
      })
      .catch(() => undefined);
  }
  return { record, created: !existing };
}

/** A10 — may this reviewer decide/see evidence from this student? (Administrators and examination officers: any student.) */
export async function reviewerMayReview(actor: Actor, studentId: string): Promise<boolean> {
  if (REVIEW_ANY_STUDENT.has(actor.role)) return true;
  if (actor.role !== "TRAINER") return false;
  const taught = await taughtUnitIds(actor.id);
  if (taught.size === 0) return false;
  const rows = await prisma.enrollment.findMany({
    where: { studentId, status: { not: "withdrawn" } },
    select: { unitId: true },
  });
  return mayReviewStudent(
    actor.role,
    rows.map((r) => r.unitId).filter((u): u is string => !!u),
    taught,
  );
}

export async function submitEvidence(
  studentUserId: string,
  input: {
    competencyId: string;
    description: string;
    evidenceUrl?: string;
    fileAssetIds?: string[];
  },
) {
  const student = await prisma.student.findUnique({
    where: { userId: studentUserId },
    select: { id: true, programmeId: true },
  });
  if (!student) throw new CurriculumError("No student record for this account.", 404);
  const competency = await prisma.competency.findUnique({
    where: { id: input.competencyId },
    select: { id: true, programmeId: true },
  });
  if (!competency) throw new CurriculumError("Competency not found.", 404);
  if (competency.programmeId !== student.programmeId)
    throw new CurriculumError(
      "That competency is not part of your programme.",
      400,
      "PROGRAMME_MISMATCH",
    );
  const pending = await prisma.competencyEvidence.count({
    where: { studentId: student.id, competencyId: competency.id, status: "pending" },
  });
  if (pending >= 3)
    throw new CurriculumError(
      "You already have 3 submissions waiting for review on this competency. Wait for a decision before adding more.",
      409,
      "TOO_MANY_PENDING",
    );
  return prisma.competencyEvidence.create({
    data: {
      studentId: student.id,
      competencyId: competency.id,
      description: input.description.trim(),
      evidenceUrl: input.evidenceUrl || null,
      fileAssetIds: [...new Set(input.fileAssetIds ?? [])],
    },
  });
}

export async function reviewEvidence(
  actor: Actor,
  id: string,
  input: {
    decision: "accepted" | "rejected";
    reviewNote?: string;
    awardLevel: "competent" | "advanced";
  },
) {
  const evidence = await prisma.competencyEvidence.findUnique({ where: { id } });
  if (!evidence) throw new CurriculumError("Evidence submission not found.", 404);
  // A10 — a trainer may only decide evidence from students on units they teach
  if (!(await reviewerMayReview(actor, evidence.studentId)))
    throw new CurriculumError("This student is not on one of your units.", 403, "NOT_YOUR_STUDENT");
  const problem = reviewProblem(evidence.status, input.decision, input.reviewNote);
  if (problem) throw new CurriculumError(problem, 409, "ALREADY_REVIEWED");

  const level = await prisma.$transaction(async (tx) => {
    // the status guard makes two simultaneous reviews safe: only one can flip pending -> decided
    const flipped = await tx.competencyEvidence.updateMany({
      where: { id, status: "pending" },
      data: {
        status: input.decision,
        reviewedById: actor.id,
        reviewedAt: new Date(),
        reviewNote: input.reviewNote?.trim() || null,
      },
    });
    if (!flipped.count)
      throw new CurriculumError(
        "This evidence was just reviewed by someone else.",
        409,
        "ALREADY_REVIEWED",
      );
    if (input.decision !== "accepted") return undefined;
    const existing = await tx.competencyRecord.findFirst({
      where: { studentId: evidence.studentId, competencyId: evidence.competencyId },
      orderBy: { createdAt: "desc" },
    });
    const merged = mergeAward(existing?.level, input.awardLevel);
    if (existing)
      await tx.competencyRecord.update({
        where: { id: existing.id },
        data: {
          level: merged,
          evidenceSummary: evidence.description,
          trainerVerifiedById: actor.id,
          achievedAt: existing.achievedAt ?? new Date(),
        },
      });
    else
      await tx.competencyRecord.create({
        data: {
          studentId: evidence.studentId,
          competencyId: evidence.competencyId,
          level: merged,
          evidenceSummary: evidence.description,
          trainerVerifiedById: actor.id,
          achievedAt: new Date(),
        },
      });
    await logCompetencyStatus(tx, {
      studentId: evidence.studentId,
      competencyId: evidence.competencyId,
      from: existing?.level,
      to: merged,
      by: actor.id,
      reason: "Evidence accepted",
    }); // A31 CMP019
    return merged;
  });
  const updated = await prisma.competencyEvidence.findUniqueOrThrow({ where: { id } });
  await audit(
    actor.id,
    input.decision === "accepted" ? "COMPETENCY_EVIDENCE_ACCEPTED" : "COMPETENCY_EVIDENCE_REJECTED",
    "CompetencyEvidence",
    id,
    { level },
  );
  // A23 (TRN034): the student is told the decision (and the reviewer's note when rejected); before, they had to look for it.
  const owner = await prisma.student.findUnique({
    where: { id: evidence.studentId },
    select: { userId: true },
  });
  if (owner) {
    await prisma.notification
      .create({
        data: {
          userId: owner.userId,
          channel: "in_app",
          sentAt: new Date(),
          title:
            input.decision === "accepted"
              ? "Your competency evidence was accepted"
              : "Your competency evidence needs more work",
          body:
            input.decision === "accepted"
              ? "A trainer accepted your evidence. See your Competency Passport."
              : `A trainer did not accept this evidence: ${(input.reviewNote ?? "").trim().slice(0, 300)}`,
        },
      })
      .catch(() => undefined);
  }
  return updated;
}

/** An employer may verify only students who have (or had) a placement with that employer. */
export async function industryVerify(actor: Actor, recordId: string) {
  const profile = await prisma.employerProfile.findUnique({ where: { userId: actor.id } });
  if (!profile) throw new CurriculumError("No employer profile linked to this account.", 400);
  const record = await prisma.competencyRecord.findUnique({ where: { id: recordId } });
  if (!record) throw new CurriculumError("Competency record not found.", 404);
  const placement = await prisma.attachmentPlacement.findFirst({
    where: {
      studentId: record.studentId,
      employerId: profile.employerId,
      status: { in: ["active", "completed"] },
    },
    select: { id: true },
  });
  if (!placement)
    throw new CurriculumError(
      "You can only verify competencies of students placed with your organisation.",
      403,
      "NO_PLACEMENT",
    );
  if (record.level === "developing")
    throw new CurriculumError(
      "Only a competency already signed off by a trainer can be industry-verified.",
      409,
      "NOT_ACHIEVED",
    );
  const updated = await prisma.competencyRecord.update({
    where: { id: recordId },
    data: { industryVerifiedByEmployerId: profile.employerId },
  });
  await audit(actor.id, "COMPETENCY_INDUSTRY_VERIFIED", "CompetencyRecord", recordId, {
    employerId: profile.employerId,
  });
  return updated;
}
