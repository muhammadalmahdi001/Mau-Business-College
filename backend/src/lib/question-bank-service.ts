// A12 (QBN001-013, QBN017-018, QBN029, QBN031-034) — the question-bank service. Routes call these functions; every rule lives in
// question-bank-rules.ts (pure) and is applied here against the database.
import { hasBankAccess } from "./question-bank-access-service.js"; // A33 QBN030
import { assertNotExactDuplicate } from "./question-duplicate-detection-service.js"; // A33 QBN015
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import { CurriculumError, taughtUnitIds } from "./curriculum-coverage-db.js";
import { assertUnitAccess } from "./learning-outcomes-db.js";
import {
  approvalProblem,
  bloomTotal,
  blueprintCoverage,
  blueprintProblem,
  checkBankQuestion,
  contentChanged,
  distributionShares,
  distributionTotalsProblem,
  drawBlueprintPaper,
  isLiveUsable,
  normaliseTags,
  normaliseTopic,
  observedDifficulty,
  retirementProblem,
  type BankQuestionDraft,
  type PoolQuestion,
} from "./question-bank-rules.js";

type Actor = { id: string; role: string };

const audit = (userId: string, action: string, entityId: string, metadata?: object) =>
  prisma.auditLog
    .create({
      data: {
        userId,
        action,
        entityType: "Question",
        entityId,
        metadata: (metadata ?? {}) as Prisma.InputJsonValue,
      },
    })
    .catch(() => undefined);

/** Who may add questions to a unit's bank: trainers of that unit, the examination office, super admin. */
async function assertAuthorAccess(actor: Actor, unitId: string) {
  if (actor.role === "EXAMINATION_OFFICER" || actor.role === "SUPER_ADMIN") return;
  if (actor.role === "TRAINER" && (await taughtUnitIds(actor.id)).has(unitId)) return;
  if (await hasBankAccess(actor.id, unitId, "author")) return; // A33 QBN030
  throw new CurriculumError("You don't teach this unit.", 403, "NOT_YOUR_UNIT");
}

async function loadQuestionFor(actor: Actor, id: string, write: boolean) {
  const q = await prisma.question.findUnique({ where: { id } });
  if (!q) throw new CurriculumError("Question not found.", 404, "NOT_FOUND");
  if (write) await assertAuthorAccess(actor, q.unitId);
  else await assertUnitAccess(actor, q.unitId, false);
  return q;
}

/** QBN005/QBN006: an outcome must belong to the question's unit, a competency to the unit's programme. */
async function checkLinks(
  unitId: string,
  learningOutcomeId?: string | null,
  competencyId?: string | null,
) {
  const unit = await prisma.unit.findUnique({
    where: { id: unitId },
    select: { id: true, programmeId: true },
  });
  if (!unit) throw new CurriculumError("Unit not found.", 404, "NOT_FOUND");
  if (learningOutcomeId) {
    const lo = await prisma.learningOutcome.findUnique({
      where: { id: learningOutcomeId },
      select: { unitId: true },
    });
    if (!lo) throw new CurriculumError("Learning outcome not found.", 404, "NOT_FOUND");
    if (lo.unitId !== unitId)
      throw new CurriculumError(
        "That outcome belongs to a different unit from the question.",
        400,
        "UNIT_MISMATCH",
      );
  }
  if (competencyId) {
    const c = await prisma.competency.findUnique({
      where: { id: competencyId },
      select: { programmeId: true },
    });
    if (!c) throw new CurriculumError("Competency not found.", 404, "NOT_FOUND");
    if (c.programmeId !== unit.programmeId)
      throw new CurriculumError(
        "That competency belongs to a different programme from this unit.",
        400,
        "PROGRAMME_MISMATCH",
      );
  }
}

export type CreateBankQuestionInput = BankQuestionDraft & {
  unitId: string;
  learningOutcomeId?: string | null;
  competencyId?: string | null;
  explanation?: string | null;
};

/** QBN001-009: add a question to the central bank, validated, attributed to its author and unapproved. */
export async function createBankQuestion(actor: Actor, input: CreateBankQuestionInput) {
  await assertAuthorAccess(actor, input.unitId);
  const checked = checkBankQuestion(input);
  if (!checked.ok) throw new CurriculumError(checked.message, 400, "INVALID_QUESTION");
  await assertNotExactDuplicate(input.unitId, checked.prompt); // A33 QBN015
  await checkLinks(input.unitId, input.learningOutcomeId, input.competencyId);
  const q = await prisma.question.create({
    data: {
      unitId: input.unitId,
      type: checked.type,
      prompt: checked.prompt,
      options: checked.options,
      correctAnswer: checked.correctAnswer,
      marks: checked.marks,
      difficulty: checked.difficulty,
      topic: checked.topic,
      tags: checked.tags,
      explanation: input.explanation?.trim() || null,
      config: checked.config ? (checked.config as Prisma.InputJsonValue) : Prisma.JsonNull,
      learningOutcomeId: input.learningOutcomeId || null,
      competencyId: input.competencyId || null,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "bank.question.create", q.id, { unitId: q.unitId, type: q.type });
  return q;
}

export type BankFilter = {
  status?: "all" | "approved" | "pending" | "retired";
  difficulty?: string;
  topic?: string;
  tag?: string;
  outcomeId?: string;
  competencyId?: string;
  q?: string;
  mine?: boolean;
  take?: number;
  skip?: number;
};

/** QBN001-009: one unit's bank, with answer keys (staff only), filtered, and with the author's name shown. */
export async function listBank(actor: Actor, unitId: string, f: BankFilter = {}) {
  await assertUnitAccess(actor, unitId, false);
  const status = f.status ?? "all";
  const where: Prisma.QuestionWhereInput = {
    unitId,
    ...(status === "retired" ? { archivedAt: { not: null } } : { archivedAt: null }),
    ...(status === "approved"
      ? { approvedById: { not: null } }
      : status === "pending"
        ? { approvedById: null }
        : {}),
    ...(f.difficulty ? { difficulty: f.difficulty } : {}),
    ...(f.topic ? { topic: { equals: f.topic, mode: "insensitive" as const } } : {}),
    ...(f.tag ? { tags: { has: f.tag.trim().toLowerCase() } } : {}),
    ...(f.outcomeId ? { learningOutcomeId: f.outcomeId } : {}),
    ...(f.competencyId ? { competencyId: f.competencyId } : {}),
    ...(f.mine ? { createdById: actor.id } : {}),
    ...(f.q?.trim() ? { prompt: { contains: f.q.trim(), mode: "insensitive" as const } } : {}),
  };
  const take = Math.min(Math.max(f.take ?? 200, 1), 500);
  const [rows, total] = await Promise.all([
    prisma.question.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take,
      skip: Math.max(f.skip ?? 0, 0),
      include: {
        learningOutcome: { select: { code: true, level: true } },
        competency: { select: { name: true } },
      },
    }),
    prisma.question.count({ where }),
  ]);
  const authorIds = [...new Set(rows.map((r) => r.createdById).filter((x): x is string => !!x))];
  const authors = authorIds.length
    ? await prisma.user.findMany({
        where: { id: { in: authorIds } },
        select: {
          id: true,
          email: true,
          trainer: { select: { fullName: true } },
          staff: { select: { fullName: true } },
        },
      })
    : [];
  const authorName = new Map(
    authors.map((a) => [a.id, a.trainer?.fullName ?? a.staff?.fullName ?? a.email]),
  );
  return {
    total,
    items: rows.map((r) => ({
      ...r,
      authorName: r.createdById
        ? (authorName.get(r.createdById) ?? "Unknown")
        : "Unknown (before authors were recorded)",
      status: r.archivedAt ? "retired" : r.approvedById ? "approved" : "pending",
    })),
  };
}

/** QBN001-007: the bank at a glance — counts by status, difficulty, topic, outcome and competency. */
export async function bankSummary(actor: Actor, unitId: string) {
  await assertUnitAccess(actor, unitId, false);
  const rows = await prisma.question.findMany({
    where: { unitId },
    select: {
      approvedById: true,
      archivedAt: true,
      difficulty: true,
      topic: true,
      tags: true,
      learningOutcomeId: true,
      competencyId: true,
      learningOutcome: { select: { code: true } },
      competency: { select: { name: true } },
    },
  });
  const live = rows.filter((r) => !r.archivedAt);
  const tally = <T>(items: T[], key: (t: T) => string | null) => {
    const m = new Map<string, number>();
    for (const i of items) {
      const k = key(i);
      if (k) m.set(k, (m.get(k) ?? 0) + 1);
    }
    return [...m.entries()]
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  };
  return {
    unitId,
    total: rows.length,
    approved: live.filter((r) => r.approvedById).length,
    pending: live.filter((r) => !r.approvedById).length,
    retired: rows.length - live.length,
    byDifficulty: tally(live, (r) => r.difficulty),
    byTopic: tally(live, (r) => r.topic),
    byOutcome: tally(live, (r) => r.learningOutcome?.code ?? null),
    byCompetency: tally(live, (r) => r.competency?.name ?? null),
    byTag: tally(
      live.flatMap((r) => r.tags.map((t) => ({ t }))),
      (x) => x.t,
    ),
    unmappedToOutcome: live.filter((r) => !r.learningOutcomeId).length,
  };
}

/** QBN011: examination-office approval. */
export async function approveBankQuestion(actor: Actor, id: string) {
  const q = await prisma.question.findUnique({ where: { id } });
  if (!q) throw new CurriculumError("Question not found.", 404, "NOT_FOUND");
  const problem = approvalProblem(q, actor);
  if (problem) throw new CurriculumError(problem.message, problem.status, problem.code);
  const updated = await prisma.question.update({ where: { id }, data: { approvedById: actor.id } });
  await audit(actor.id, "bank.question.approve", id, {
    version: q.version,
    authorId: q.createdById,
  });
  return updated;
}

/** QBN011: send an unapproved question back, or withdraw approval of an approved one that is not in a live assessment. */
export async function withdrawApproval(actor: Actor, id: string, reason: string) {
  if (!["EXAMINATION_OFFICER", "SUPER_ADMIN"].includes(actor.role))
    throw new CurriculumError("Only the examination office can do that.", 403, "FORBIDDEN");
  if (reason.trim().length < 3)
    throw new CurriculumError("Say why approval is being withdrawn.", 400, "REASON_REQUIRED");
  const q = await prisma.question.findUnique({ where: { id } });
  if (!q) throw new CurriculumError("Question not found.", 404, "NOT_FOUND");
  if (!q.approvedById)
    throw new CurriculumError("This question is not approved.", 409, "NOT_APPROVED");
  const live = await prisma.assessmentQuestion.findMany({
    where: { questionId: id, assessment: { isDraft: false } },
    select: { assessment: { select: { title: true } } },
  });
  if (live.length)
    throw new CurriculumError(
      `This question is in a published assessment (${live
        .map((l) => l.assessment.title)
        .slice(0, 3)
        .join(", ")}).`,
      409,
      "IN_USE",
    );
  const updated = await prisma.question.update({ where: { id }, data: { approvedById: null } });
  await audit(actor.id, "bank.question.unapprove", id, { reason: reason.trim() });
  return updated;
}

/** QBN012: edit a bank question. Wording or key changes snapshot the old version and need re-approval; labels do not. */
export async function updateBankQuestion(
  actor: Actor,
  id: string,
  input: BankQuestionDraft & {
    learningOutcomeId?: string | null;
    competencyId?: string | null;
    explanation?: string | null;
  },
) {
  const q = await loadQuestionFor(actor, id, true);
  if (q.archivedAt)
    throw new CurriculumError(
      "This question is retired. Restore it before editing.",
      409,
      "RETIRED",
    );
  if (actor.role === "TRAINER" && q.createdById !== actor.id)
    throw new CurriculumError("Only the question's author can edit it.", 403, "NOT_AUTHOR");
  const live = await prisma.assessmentQuestion.findMany({
    where: { questionId: id, assessment: { isDraft: false } },
    select: { assessment: { select: { title: true } } },
  });
  if (live.length)
    throw new CurriculumError(
      `This question is in a published assessment (${live
        .map((l) => l.assessment.title)
        .slice(0, 3)
        .join(", ")}). Unpublish it or write a new question.`,
      409,
      "IN_USE",
    );
  const checked = checkBankQuestion(input);
  if (!checked.ok) throw new CurriculumError(checked.message, 400, "INVALID_QUESTION");
  if (input.learningOutcomeId !== undefined || input.competencyId !== undefined)
    await checkLinks(q.unitId, input.learningOutcomeId, input.competencyId);
  const changed = contentChanged(q, {
    type: checked.type,
    prompt: checked.prompt,
    options: checked.options,
    correctAnswer: checked.correctAnswer,
    marks: checked.marks,
    config: checked.config,
  });
  return prisma.$transaction(async (tx) => {
    if (changed) {
      await tx.questionVersion.create({
        data: {
          questionId: q.id,
          version: q.version,
          editedById: actor.id,
          snapshot: {
            type: q.type,
            prompt: q.prompt,
            options: q.options,
            correctAnswer: q.correctAnswer,
            marks: q.marks,
            difficulty: q.difficulty,
            topic: q.topic,
            explanation: q.explanation,
            config: q.config ?? null,
            mediaUrl: q.mediaUrl ?? null,
            mediaKind: q.mediaKind ?? null,
            tags: q.tags,
          } as Prisma.InputJsonValue,
        },
      });
    }
    const u = await tx.question.update({
      where: { id },
      data: {
        type: checked.type,
        prompt: checked.prompt,
        options: checked.options,
        correctAnswer: checked.correctAnswer,
        marks: checked.marks,
        difficulty: checked.difficulty,
        topic: checked.topic,
        tags: checked.tags,
        explanation:
          input.explanation === undefined ? q.explanation : input.explanation?.trim() || null,
        config: checked.config ? (checked.config as Prisma.InputJsonValue) : Prisma.JsonNull,
        ...(input.learningOutcomeId !== undefined
          ? { learningOutcomeId: input.learningOutcomeId || null }
          : {}),
        ...(input.competencyId !== undefined ? { competencyId: input.competencyId || null } : {}),
        ...(changed ? { version: { increment: 1 }, approvedById: null } : {}),
        updatedAt: new Date(),
      },
    });
    await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: "bank.question.update",
        entityType: "Question",
        entityId: id,
        metadata: { changed, fromVersion: q.version },
      },
    });
    return { question: u, needsReapproval: changed && !!q.approvedById, versioned: changed };
  });
}

/** QBN013: retire a question — it leaves the bank and every future draw, but stays on assessments already sat. */
export async function retireQuestion(actor: Actor, id: string, reason: string | undefined) {
  const q = await loadQuestionFor(actor, id, true);
  if (actor.role === "TRAINER" && q.createdById !== actor.id)
    throw new CurriculumError("Only the question's author can retire it.", 403, "NOT_AUTHOR");
  const live = await prisma.assessmentQuestion.findMany({
    where: { questionId: id, assessment: { isDraft: false } },
    select: { assessment: { select: { title: true } } },
  });
  const problem = retirementProblem(
    q,
    reason,
    live.map((l) => l.assessment.title),
  );
  if (problem) throw new CurriculumError(problem, 409, "CANNOT_RETIRE");
  const updated = await prisma.question.update({
    where: { id },
    data: { archivedAt: new Date(), archivedReason: reason!.trim(), archivedById: actor.id },
  });
  await audit(actor.id, "bank.question.retire", id, { reason: reason!.trim() });
  return updated;
}

export async function restoreQuestion(actor: Actor, id: string) {
  const q = await loadQuestionFor(actor, id, true);
  if (!q.archivedAt) throw new CurriculumError("This question is not retired.", 409, "NOT_RETIRED");
  const updated = await prisma.question.update({
    where: { id },
    data: { archivedAt: null, archivedReason: null, archivedById: null },
  });
  await audit(actor.id, "bank.question.restore", id);
  return updated;
}

/** QBN029: the full change history of one question — every audit entry and every stored version, newest first. */
export async function questionHistory(actor: Actor, id: string) {
  const q = await loadQuestionFor(actor, id, false);
  const [events, versions] = await Promise.all([
    prisma.auditLog.findMany({
      where: { entityType: "Question", entityId: id },
      orderBy: { createdAt: "desc" },
      take: 200,
      include: { user: { select: { email: true } } },
    }),
    prisma.questionVersion.findMany({
      where: { questionId: id },
      orderBy: { version: "desc" },
      take: 100,
    }),
  ]);
  return {
    questionId: id,
    currentVersion: q.version,
    createdById: q.createdById,
    events: events.map((e) => ({
      at: e.createdAt,
      action: e.action,
      by: e.user?.email ?? null,
      details: e.metadata,
    })),
    versions: versions.map((v) => ({
      version: v.version,
      editedAt: v.editedAt,
      editedById: v.editedById,
      snapshot: v.snapshot,
    })),
  };
}

/** QBN017/QBN018: how each question has actually performed, for the units the caller may see. */
export async function questionPerformance(actor: Actor, unitId?: string) {
  let unitIds: string[] | null = null;
  if (unitId) {
    await assertUnitAccess(actor, unitId, false);
    unitIds = [unitId];
  } else if (actor.role === "TRAINER") unitIds = [...(await taughtUnitIds(actor.id))];
  const questions = await prisma.question.findMany({
    where: { archivedAt: null, ...(unitIds ? { unitId: { in: unitIds } } : {}) },
    select: {
      id: true,
      prompt: true,
      difficulty: true,
      unitId: true,
      marks: true,
      responses: { select: { isCorrect: true, marksAwarded: true } },
    },
    take: 2000,
  });
  return questions.map((q) => {
    const judged = q.responses.filter((r) => r.isCorrect !== null);
    const correct = judged.filter((r) => r.isCorrect === true).length;
    const { rate, label } = observedDifficulty(correct, judged.length);
    return {
      questionId: q.id,
      unitId: q.unitId,
      prompt: q.prompt,
      labeledDifficulty: q.difficulty,
      observedDifficulty: label,
      timesUsed: q.responses.length,
      answeredAndMarked: judged.length,
      observedCorrectRate: rate === null ? null : Math.round(rate * 1000) / 1000,
      miscalibrated: label !== null && label !== q.difficulty,
      enoughData: label !== null,
    };
  });
}

// ---------------------------------------------------------------------------------------------------------------- blueprints

const toPool = (
  rows: {
    id: string;
    difficulty: string;
    topic: string | null;
    learningOutcomeId: string | null;
    marks: number;
    learningOutcome: { level: string } | null;
  }[],
): PoolQuestion[] =>
  rows.map((q) => ({
    id: q.id,
    difficulty: q.difficulty,
    topic: q.topic,
    learningOutcomeId: q.learningOutcomeId,
    bloom: q.learningOutcome?.level ?? null,
    marks: q.marks,
  }));

async function livePool(unitId: string): Promise<PoolQuestion[]> {
  const rows = await prisma.question.findMany({
    where: { unitId, approvedById: { not: null }, archivedAt: null },
    select: {
      id: true,
      difficulty: true,
      topic: true,
      learningOutcomeId: true,
      marks: true,
      learningOutcome: { select: { level: true } },
    },
  });
  return toPool(rows);
}

const parseWeights = <T>(v: unknown): T[] | null => (Array.isArray(v) ? (v as T[]) : null);
const parseMix = (v: unknown): { easy: number; medium: number; hard: number } | null =>
  v && typeof v === "object" && !Array.isArray(v)
    ? {
        easy: Number((v as any).easy ?? 0),
        medium: Number((v as any).medium ?? 0),
        hard: Number((v as any).hard ?? 0),
      }
    : null;

export function blueprintShape(bp: {
  rememberCount: number;
  understandCount: number;
  applyCount: number;
  analyzeCount: number;
  evaluateCount: number;
  topicWeights: unknown;
  outcomeWeights: unknown;
  difficultyMix: unknown;
}) {
  return {
    rememberCount: bp.rememberCount,
    understandCount: bp.understandCount,
    applyCount: bp.applyCount,
    analyzeCount: bp.analyzeCount,
    evaluateCount: bp.evaluateCount,
    topicWeights: parseWeights<{ topic: string; count: number }>(bp.topicWeights),
    outcomeWeights: parseWeights<{ learningOutcomeId: string; count: number }>(bp.outcomeWeights),
    difficultyMix: parseMix(bp.difficultyMix),
  };
}

type BlueprintWrite = {
  name?: string;
  description?: string | null;
  totalMarks?: number;
  durationMinutes?: number;
  passMarks?: number;
  rememberCount?: number;
  understandCount?: number;
  applyCount?: number;
  analyzeCount?: number;
  evaluateCount?: number;
  topicWeights?: { topic: string; count: number }[] | null;
  outcomeWeights?: { learningOutcomeId: string; count: number }[] | null;
  difficultyMix?: { easy: number; medium: number; hard: number } | null;
};

const BLUEPRINT_DEFAULTS = {
  totalMarks: 100,
  durationMinutes: 120,
  passMarks: 50,
  rememberCount: 5,
  understandCount: 10,
  applyCount: 8,
  analyzeCount: 5,
  evaluateCount: 2,
};

/** QBN031-034: create a blueprint for a programme. Zero counts are kept (they used to be replaced by the defaults). */
export async function createBlueprint(
  actor: Actor,
  programmeId: string,
  input: BlueprintWrite & { name: string },
) {
  const programme = await prisma.programme.findUnique({
    where: { id: programmeId },
    select: { id: true },
  });
  if (!programme) throw new CurriculumError("Programme not found.", 404, "NOT_FOUND");
  if (!input.name?.trim())
    throw new CurriculumError("Give the blueprint a name.", 400, "NAME_REQUIRED");
  const merged = {
    ...BLUEPRINT_DEFAULTS,
    ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined && v !== null)),
  } as typeof BLUEPRINT_DEFAULTS & BlueprintWrite;
  const problem =
    blueprintProblem(input, merged) ??
    distributionTotalsProblem({
      ...merged,
      topicWeights: input.topicWeights,
      outcomeWeights: input.outcomeWeights,
      difficultyMix: input.difficultyMix,
    });
  if (problem) throw new CurriculumError(problem, 400, "INVALID_BLUEPRINT");
  if (bloomTotal(merged) < 1)
    throw new CurriculumError("A blueprint needs at least one question.", 400, "EMPTY_BLUEPRINT");
  await assertOutcomesInProgramme(
    programmeId,
    input.outcomeWeights?.map((o) => o.learningOutcomeId) ?? [],
  );
  const bp = await prisma.examBlueprint.create({
    data: {
      programmeId,
      name: input.name.trim().slice(0, 200),
      description: input.description?.trim() || null,
      totalMarks: merged.totalMarks,
      durationMinutes: merged.durationMinutes,
      passMarks: merged.passMarks,
      rememberCount: merged.rememberCount,
      understandCount: merged.understandCount,
      applyCount: merged.applyCount,
      analyzeCount: merged.analyzeCount,
      evaluateCount: merged.evaluateCount,
      topicWeights: input.topicWeights
        ? (input.topicWeights as Prisma.InputJsonValue)
        : Prisma.JsonNull,
      outcomeWeights: input.outcomeWeights
        ? (input.outcomeWeights as Prisma.InputJsonValue)
        : Prisma.JsonNull,
      difficultyMix: input.difficultyMix
        ? (input.difficultyMix as Prisma.InputJsonValue)
        : Prisma.JsonNull,
    },
  });
  await prisma.auditLog
    .create({
      data: {
        userId: actor.id,
        action: "blueprint.create",
        entityType: "ExamBlueprint",
        entityId: bp.id,
        metadata: { programmeId },
      },
    })
    .catch(() => undefined);
  return bp;
}

async function assertOutcomesInProgramme(programmeId: string, outcomeIds: string[]) {
  if (!outcomeIds.length) return;
  const found = await prisma.learningOutcome.findMany({
    where: { id: { in: outcomeIds }, unit: { programmeId } },
    select: { id: true },
  });
  if (found.length !== new Set(outcomeIds).size)
    throw new CurriculumError(
      "Every weighted learning outcome must belong to a unit of this programme.",
      400,
      "OUTCOME_MISMATCH",
    );
}

/** Only whitelisted fields are written (the update route used to pass the whole request body to Prisma). */
export async function updateBlueprint(actor: Actor, id: string, input: BlueprintWrite) {
  const bp = await prisma.examBlueprint.findUnique({ where: { id } });
  if (!bp) throw new CurriculumError("Blueprint not found.", 404, "NOT_FOUND");
  const current = blueprintShape(bp);
  const next = {
    totalMarks: input.totalMarks ?? bp.totalMarks,
    durationMinutes: input.durationMinutes ?? bp.durationMinutes,
    passMarks: input.passMarks ?? bp.passMarks,
    rememberCount: input.rememberCount ?? bp.rememberCount,
    understandCount: input.understandCount ?? bp.understandCount,
    applyCount: input.applyCount ?? bp.applyCount,
    analyzeCount: input.analyzeCount ?? bp.analyzeCount,
    evaluateCount: input.evaluateCount ?? bp.evaluateCount,
    topicWeights: input.topicWeights === undefined ? current.topicWeights : input.topicWeights,
    outcomeWeights:
      input.outcomeWeights === undefined ? current.outcomeWeights : input.outcomeWeights,
    difficultyMix: input.difficultyMix === undefined ? current.difficultyMix : input.difficultyMix,
  };
  const problem = blueprintProblem(next, next) ?? distributionTotalsProblem(next);
  if (problem) throw new CurriculumError(problem, 400, "INVALID_BLUEPRINT");
  if (bloomTotal(next) < 1)
    throw new CurriculumError("A blueprint needs at least one question.", 400, "EMPTY_BLUEPRINT");
  await assertOutcomesInProgramme(
    bp.programmeId,
    next.outcomeWeights?.map((o) => o.learningOutcomeId) ?? [],
  );
  const updated = await prisma.examBlueprint.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name.trim().slice(0, 200) || bp.name } : {}),
      ...(input.description !== undefined
        ? { description: input.description?.trim() || null }
        : {}),
      totalMarks: next.totalMarks,
      durationMinutes: next.durationMinutes,
      passMarks: next.passMarks,
      rememberCount: next.rememberCount,
      understandCount: next.understandCount,
      applyCount: next.applyCount,
      analyzeCount: next.analyzeCount,
      evaluateCount: next.evaluateCount,
      topicWeights: next.topicWeights
        ? (next.topicWeights as Prisma.InputJsonValue)
        : Prisma.JsonNull,
      outcomeWeights: next.outcomeWeights
        ? (next.outcomeWeights as Prisma.InputJsonValue)
        : Prisma.JsonNull,
      difficultyMix: next.difficultyMix
        ? (next.difficultyMix as Prisma.InputJsonValue)
        : Prisma.JsonNull,
    },
  });
  await prisma.auditLog
    .create({
      data: {
        userId: actor.id,
        action: "blueprint.update",
        entityType: "ExamBlueprint",
        entityId: id,
        metadata: { fields: Object.keys(input) },
      },
    })
    .catch(() => undefined);
  return updated;
}

export async function deleteBlueprint(actor: Actor, id: string) {
  const bp = await prisma.examBlueprint.findUnique({
    where: { id },
    include: { _count: { select: { assessments: true } } },
  });
  if (!bp) throw new CurriculumError("Blueprint not found.", 404, "NOT_FOUND");
  if (bp._count.assessments > 0)
    throw new CurriculumError(
      `${bp._count.assessments} assessment(s) were made from this blueprint, so it cannot be deleted.`,
      409,
      "IN_USE",
    );
  await prisma.examBlueprint.delete({ where: { id } });
  await prisma.auditLog
    .create({
      data: {
        userId: actor.id,
        action: "blueprint.delete",
        entityType: "ExamBlueprint",
        entityId: id,
        metadata: { name: bp.name },
      },
    })
    .catch(() => undefined);
}

/** QBN031-034: can this unit's live bank satisfy the blueprint, dimension by dimension? */
export async function blueprintReadiness(blueprintId: string, unitId: string) {
  const bp = await prisma.examBlueprint.findUnique({ where: { id: blueprintId } });
  if (!bp) throw new CurriculumError("Blueprint not found.", 404, "NOT_FOUND");
  const unit = await prisma.unit.findUnique({
    where: { id: unitId },
    select: { id: true, programmeId: true },
  });
  if (!unit) throw new CurriculumError("Unit not found.", 404, "NOT_FOUND");
  if (unit.programmeId !== bp.programmeId)
    throw new CurriculumError(
      "This blueprint belongs to a different programme from the unit.",
      400,
      "PROGRAMME_MISMATCH",
    );
  const shape = blueprintShape(bp);
  const cov = blueprintCoverage(shape, await livePool(unitId));
  return { bp, shape, ...cov };
}

/**
 * QBN031: build the paper a blueprint describes, as a fixed, ordered question list on a new DRAFT assessment, so it can be
 * reviewed and published through the usual flow. The assessment's total marks come from the blueprint; marks are scaled at marking.
 */
export async function generatePaperFromBlueprint(
  actor: Actor,
  input: {
    blueprintId: string;
    unitId: string;
    courseId: string;
    title: string;
    type: "CAT" | "FINAL_EXAM" | "FORMATIVE_QUIZ" | "PRACTICAL" | "ASSIGNMENT";
    scheduledAt?: Date | null;
    maxAttempts: number;
    instructions?: string | null;
  },
) {
  const course = await prisma.course.findUnique({
    where: { id: input.courseId },
    select: { id: true, unitId: true },
  });
  if (!course) throw new CurriculumError("Course not found.", 404, "NOT_FOUND");
  if (course.unitId !== input.unitId)
    throw new CurriculumError("That course does not teach this unit.", 400, "UNIT_MISMATCH");
  if (actor.role === "TRAINER") {
    const { canTeachCourse } = await import("./course-access.js");
    if (!(await canTeachCourse(actor, input.courseId)))
      throw new CurriculumError("You don't teach this course.", 403, "NOT_YOUR_COURSE");
  }
  const ready = await blueprintReadiness(input.blueprintId, input.unitId);
  if (!ready.ready)
    throw Object.assign(
      new CurriculumError(
        "The approved question bank for this unit doesn't yet cover the blueprint's requirements.",
        409,
        "NOT_READY",
      ),
      { coverage: ready.lines },
    );
  const pool = await livePool(input.unitId);
  const draw = drawBlueprintPaper(
    ready.shape,
    pool,
    `${input.blueprintId}:${input.courseId}:${input.title}:${Date.now()}`,
  );
  if (!draw.ok)
    throw Object.assign(
      new CurriculumError(
        "The bank has enough questions for each requirement on its own, but no paper satisfies all of them at once. Add questions or relax a distribution.",
        409,
        "NOT_JOINTLY_SATISFIABLE",
      ),
      { coverage: draw.unmet.length ? draw.unmet : ready.lines.filter((l) => !l.met) },
    );
  const assessment = await prisma.$transaction(async (tx) => {
    const a = await tx.assessment.create({
      data: {
        courseId: input.courseId,
        title: input.title.trim(),
        type: input.type,
        totalMarks: ready.bp.totalMarks,
        durationMinutes: ready.bp.durationMinutes,
        maxAttempts: input.maxAttempts,
        blueprintId: ready.bp.id,
        builderType: "EXAMINATION",
        requiresHumanModeration: input.type !== "FORMATIVE_QUIZ",
        scheduledAt: input.scheduledAt ?? undefined,
        instructions: input.instructions?.trim() || null,
        passMarkPercent: Math.round((ready.bp.passMarks / ready.bp.totalMarks) * 100) || null,
        isDraft: true,
      },
    });
    // present the paper in Bloom order, then by question id, so the order is stable and reviewable
    const order = ["remember", "understand", "apply", "analyze", "evaluate"];
    const picked = [...draw.picked].sort(
      (x, y) =>
        order.indexOf(x.bloom ?? "") - order.indexOf(y.bloom ?? "") || x.id.localeCompare(y.id),
    );
    await tx.assessmentQuestion.createMany({
      data: picked.map((q, i) => ({ assessmentId: a.id, questionId: q.id, order: i + 1 })),
    });
    await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: "blueprint.paper.generate",
        entityType: "Assessment",
        entityId: a.id,
        metadata: { blueprintId: ready.bp.id, questions: picked.length },
      },
    });
    return a;
  });
  return { assessment, questions: draw.picked.length, coverage: ready.lines };
}

/** QBN032-034: what an assessment's paper actually contains, by topic, outcome and difficulty. */
export async function paperDistribution(actor: Actor, assessmentId: string) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { id: true, courseId: true, blueprintId: true },
  });
  if (!a) throw new CurriculumError("Assessment not found.", 404, "NOT_FOUND");
  const { canViewCourseAsStaff } = await import("./course-access.js");
  if (!(await canViewCourseAsStaff(actor, a.courseId)))
    throw new CurriculumError("You can't view this assessment.", 403, "FORBIDDEN");
  const links = await prisma.assessmentQuestion.findMany({
    where: { assessmentId },
    include: {
      question: {
        select: {
          topic: true,
          difficulty: true,
          learningOutcome: { select: { code: true, level: true } },
        },
      },
    },
  });
  return {
    assessmentId,
    questionCount: links.length,
    blueprintId: a.blueprintId,
    byTopic: distributionShares(links.map((l) => ({ key: l.question.topic ?? "(no topic)" }))),
    byOutcome: distributionShares(
      links.map((l) => ({ key: l.question.learningOutcome?.code ?? "(not mapped)" })),
    ),
    byDifficulty: distributionShares(links.map((l) => ({ key: l.question.difficulty }))),
    byLevel: distributionShares(
      links.map((l) => ({ key: l.question.learningOutcome?.level ?? "(not mapped)" })),
    ),
  };
}

export { isLiveUsable, normaliseTags, normaliseTopic };
