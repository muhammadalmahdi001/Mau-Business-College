// A16 (CBA001–CBA035) — competency-based assessment rules with no database access.
// Checklist criteria, scoring (with evidence per criterion), reassessment limits, the portfolio view and the history view.
import {
  computeOverallOutcome,
  ChecklistValidationError,
  type ChecklistCriterion,
} from "./practical-checklist.js";

export { ChecklistValidationError };
export const MAX_CRITERIA = 50;
export const MAX_ATTEMPTS = 3; // first assessment + two reassessments, unless an officer overrides
export const MAX_EVIDENCE_PER_CRITERION = 5;
export const MIN_FEEDBACK = 5;

export type CriterionInput = {
  name: string;
  description?: string;
  mandatory: boolean;
  competentWhen?: string;
  notYetWhen?: string;
};
export const MAX_INDICATOR = 500;
export type CallInput = {
  name: string;
  competent: boolean;
  comment?: string;
  evidenceAssetIds?: string[];
};

/** A checklist needs distinct criteria and at least one mandatory one — with none, every candidate would be "competent". */
export function criteriaProblem(criteria: CriterionInput[]): string | null {
  if (!criteria.length) return "Add at least one criterion.";
  if (criteria.length > MAX_CRITERIA)
    return `A checklist can have at most ${MAX_CRITERIA} criteria.`;
  const seen = new Set<string>();
  for (const c of criteria) {
    const key = c.name.trim().toLowerCase();
    if (!key) return "Every criterion needs a name.";
    if (seen.has(key))
      return `"${c.name.trim()}" appears twice; criterion names must be different.`;
    seen.add(key);
    if (
      (c.competentWhen?.length ?? 0) > MAX_INDICATOR ||
      (c.notYetWhen?.length ?? 0) > MAX_INDICATOR
    )
      return `"${c.name.trim()}": describe each level in at most ${MAX_INDICATOR} characters.`;
  }
  if (!criteria.some((c) => c.mandatory))
    return "Mark at least one criterion as mandatory; otherwise every candidate would be competent.";
  return null;
}

export const cleanCriteria = (criteria: CriterionInput[]): ChecklistCriterion[] =>
  criteria.map((c) => ({
    name: c.name.trim(),
    mandatory: c.mandatory,
    ...(c.description?.trim() ? { description: c.description.trim() } : {}),
    ...(c.competentWhen?.trim() ? { competentWhen: c.competentWhen.trim() } : {}),
    ...(c.notYetWhen?.trim() ? { notYetWhen: c.notYetWhen.trim() } : {}),
  }));

/** A29 (CBA019): what a student may read about a practical task before it is assessed — the rubric, never anyone's results. */
export function studentRubricView(t: {
  assessmentId: string;
  title: string;
  courseTitle: string;
  instructions: string | null;
  competency: string | null;
  criteria: ChecklistCriterion[];
}) {
  return {
    assessmentId: t.assessmentId,
    title: t.title,
    course: t.courseTitle,
    instructions: t.instructions,
    competency: t.competency,
    criteria: t.criteria.map((c) => ({
      name: c.name,
      description: c.description ?? null,
      mandatory: c.mandatory,
      competentWhen: c.competentWhen ?? null,
      notYetWhen: c.notYetWhen ?? null,
    })),
    rule: "Every mandatory criterion must be met to be competent. Others are recorded but do not fail the task on their own.",
  };
}

/** Criteria may be reworded freely until the first candidate has been assessed; after that they are fixed. */
export function criteriaChangeProblem(
  assessedCount: number,
  oldCriteria: { name: string; mandatory: boolean }[],
  next: { name: string; mandatory: boolean }[],
): string | null {
  if (assessedCount === 0) return null;
  const key = (xs: { name: string; mandatory: boolean }[]) =>
    xs
      .map((c) => `${c.name.trim().toLowerCase()}|${c.mandatory}`)
      .sort()
      .join("\n");
  return key(oldCriteria) === key(next)
    ? null
    : `${assessedCount} candidate(s) have already been assessed against this checklist, so its criteria can no longer change. Create a new assessment instead.`;
}

export type ScoreProblem = { status: number; message: string } | null;

/** Everything that must hold before an assessment of a candidate is recorded. */
export function scoreProblem(
  criteria: ChecklistCriterion[],
  calls: CallInput[],
  feedback: string | undefined,
  previousAttempts: number,
  opts: { override: boolean; ownedEvidence: ReadonlySet<string> },
): { problem: ScoreProblem; outcome?: "competent" | "not_yet_competent" } {
  if (previousAttempts >= MAX_ATTEMPTS && !opts.override) {
    return {
      problem: {
        status: 409,
        message: `This candidate has already been assessed ${previousAttempts} times. An examination officer must approve any further reassessment.`,
      },
    };
  }
  let outcome: "competent" | "not_yet_competent";
  try {
    outcome = computeOverallOutcome(criteria, calls);
  } catch (e) {
    if (e instanceof ChecklistValidationError)
      return { problem: { status: 400, message: e.message } };
    throw e;
  }
  const dup = calls.map((c) => c.name).find((n, i, a) => a.indexOf(n) !== i);
  if (dup) return { problem: { status: 400, message: `Criterion "${dup}" was assessed twice.` } };
  for (const c of calls) {
    const ids = c.evidenceAssetIds ?? [];
    if (ids.length > MAX_EVIDENCE_PER_CRITERION)
      return {
        problem: {
          status: 400,
          message: `At most ${MAX_EVIDENCE_PER_CRITERION} pieces of evidence can be linked to one criterion.`,
        },
      };
    const stray = ids.find((id) => !opts.ownedEvidence.has(id));
    if (stray)
      return {
        problem: {
          status: 400,
          message: `Evidence ${stray} is not one of this candidate's submitted files.`,
        },
      };
    if (!c.competent && (c.comment ?? "").trim().length < 3)
      return {
        problem: {
          status: 400,
          message: `Say what was missing for "${c.name}" so the candidate knows what to work on.`,
        },
      };
  }
  if (outcome === "not_yet_competent" && (feedback ?? "").trim().length < MIN_FEEDBACK) {
    return {
      problem: {
        status: 400,
        message:
          "Give the candidate feedback (at least 5 characters) when the outcome is not yet competent.",
      },
    };
  }
  return { problem: null, outcome };
}

export const nextAttemptNo = (attemptNos: number[]) =>
  attemptNos.length ? Math.max(...attemptNos) + 1 : 1;

/** Marks stored on the submission: a competency outcome is binary. */
export const submissionScoreFor = (
  outcome: "competent" | "not_yet_competent",
  totalMarks: number | null | undefined,
) => (outcome === "competent" ? (totalMarks ?? 0) : 0);
export const competencyResultFor = (outcome: "competent" | "not_yet_competent") =>
  outcome === "competent" ? "COMPETENT" : "NOT_YET_COMPETENT";

export type AttemptView = {
  attemptNo: number;
  overallOutcome: string;
  feedback: string | null;
  assessedAt: Date;
  criteriaCalls: CallInput[];
};

/** What a candidate sees of their own assessments: outcome per attempt, criterion comments, and what to fix next. */
export function candidateAttemptView(attempts: AttemptView[]) {
  const ordered = [...attempts].sort((a, b) => a.attemptNo - b.attemptNo);
  const latest = ordered[ordered.length - 1];
  return {
    attempts: ordered.map((a) => ({
      attemptNo: a.attemptNo,
      outcome: a.overallOutcome,
      feedback: a.feedback,
      assessedAt: a.assessedAt,
      criteria: a.criteriaCalls.map((c) => ({
        name: c.name,
        competent: c.competent,
        comment: c.comment ?? null,
        evidenceCount: c.evidenceAssetIds?.length ?? 0,
      })),
    })),
    outcome: latest?.overallOutcome ?? null,
    stillToDemonstrate:
      latest && latest.overallOutcome !== "competent"
        ? latest.criteriaCalls.filter((c) => !c.competent).map((c) => c.name)
        : [],
    attemptsLeft: Math.max(0, MAX_ATTEMPTS - ordered.length),
  };
}

export type PortfolioFacts = {
  student: { fullName: string; studentNumber: string; programme: string };
  records: {
    competency: string;
    level: string;
    achievedAt: Date | null;
    trainerVerified: boolean;
    industryVerified: boolean;
    summary: string | null;
  }[];
  evidence: {
    competency: string;
    description: string;
    status: string;
    submittedAt: Date;
    reviewNote: string | null;
    files: { name: string; kind: string; sizeBytes: number }[];
  }[];
  assessments: {
    competency: string | null;
    assessment: string;
    attemptNo: number;
    outcome: string;
    assessedAt: Date;
  }[];
  // A25 (STU032): digital-portfolio items (A23) tied to a competency. Only an APPROVED item counts; the caller may pass any status.
  portfolioItems?: {
    competency: string;
    title: string;
    reviewStatus: string;
    reviewedAt: Date | null;
    files: number;
    verifications: number;
  }[];
};

const ACHIEVED = new Set(["competent", "advanced"]);

/** The portfolio a student hands to an employer or assessor: per competency, the sign-off, the accepted evidence and the practical results. */
export function buildPortfolio(f: PortfolioFacts) {
  const approvedItems = (f.portfolioItems ?? []).filter((p) => p.reviewStatus === "approved");
  const names = [
    ...new Set([
      ...f.records.map((r) => r.competency),
      ...f.evidence.map((e) => e.competency),
      ...approvedItems.map((p) => p.competency),
    ]),
  ].sort((a, b) => a.localeCompare(b));
  const competencies = names.map((name) => {
    const record = f.records.find((r) => r.competency === name) ?? null;
    return {
      name,
      level: record?.level ?? "not yet recorded",
      achieved: !!record && ACHIEVED.has(record.level),
      achievedAt: record?.achievedAt ?? null,
      verifiedBy: [
        record?.trainerVerified ? "trainer" : null,
        record?.industryVerified ? "industry" : null,
      ].filter(Boolean) as string[],
      summary: record?.summary ?? null,
      acceptedEvidence: f.evidence.filter((e) => e.competency === name && e.status === "accepted"),
      pendingEvidence: f.evidence.filter((e) => e.competency === name && e.status === "pending")
        .length,
      practicalAssessments: f.assessments.filter((a) => a.competency === name),
      portfolioItems: approvedItems
        .filter((p) => p.competency === name)
        .map((p) => ({
          title: p.title,
          reviewedAt: p.reviewedAt,
          files: p.files,
          verifications: p.verifications,
        })),
    };
  });
  return {
    student: f.student,
    summary: {
      competencies: competencies.length,
      achieved: competencies.filter((c) => c.achieved).length,
      evidenceAccepted: competencies.reduce((n, c) => n + c.acceptedEvidence.length, 0),
      portfolioItemsApproved: competencies.reduce((n, c) => n + c.portfolioItems.length, 0),
    },
    competencies,
  };
}

/** SUP/CBA026 — one time-ordered history of everything that moved a competency: evidence decisions, practical attempts, sign-offs. */
export type HistoryEntry = {
  at: Date;
  kind: "evidence" | "practical" | "signoff";
  competency: string;
  text: string;
};
export function competencyHistory(entries: HistoryEntry[]): HistoryEntry[] {
  return [...entries].sort((a, b) => b.at.getTime() - a.at.getTime());
}

/** A25 (SKL015) — the in-app notice a student gets when a trainer records practical feedback. Nothing when there is no feedback or results are held; never names an outcome or mark. */
export function practicalFeedbackNotice(
  assessmentTitle: string,
  attemptNo: number,
  hasFeedback: boolean,
  resultsVisible: boolean,
): { title: string; body: string } | null {
  if (!hasFeedback || !resultsVisible) return null;
  return {
    title: `Practical feedback: ${assessmentTitle} (attempt ${attemptNo})`.slice(0, 120),
    body: `Your trainer has recorded feedback on your practical assessment "${assessmentTitle}". Open Competency passport, then Practical assessment results, to read it.`,
  };
}
