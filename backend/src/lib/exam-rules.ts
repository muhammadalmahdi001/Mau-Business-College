// A12 (EXM001-047) — pure examination rules. No database imports; exam-service.ts applies them. Everything here is unit-tested in
// tests/lms-a12-exams.test.ts.
import { isFixedSitting, quizClosesAt, quizOpensAt, type SittingInput } from "./quiz-engine.js";
import { scoreStats } from "./score-stats.js";

export const ASSESSMENT_TYPES = [
  "FORMATIVE_QUIZ",
  "ASSIGNMENT",
  "CAT",
  "FINAL_EXAM",
  "PRACTICAL",
] as const;
export type AssessmentTypeName = (typeof ASSESSMENT_TYPES)[number];

/** Summative types are always human-moderated (EXM001). */
export const isSummative = (t: string): boolean => t !== "FORMATIVE_QUIZ";

export type AssessmentDraft = {
  type?: string;
  title?: string;
  totalMarks?: number;
  scheduledAt?: Date | null;
  opensAt?: Date | null;
  closesAt?: Date | null;
  durationMinutes?: number | null;
  maxAttempts?: number;
  instructions?: string | null;
  passMarkPercent?: number | null;
};

const MIN = 60_000;

/**
 * EXM001/003/007/008: what an examination may be configured as. Returns the first problem as a sentence, or null.
 * `creating` additionally refuses a sitting scheduled in the past and requires a time limit for CATs and final exams.
 */
export function assessmentProblem(
  d: AssessmentDraft,
  ctx: { now: Date; creating: boolean },
): string | null {
  if (ctx.creating || d.type !== undefined) {
    if (!d.type || !(ASSESSMENT_TYPES as readonly string[]).includes(d.type))
      return "Choose an assessment type.";
  }
  if (ctx.creating || d.title !== undefined) {
    const t = (d.title ?? "").trim();
    if (t.length < 2 || t.length > 200) return "The title must be 2 to 200 characters.";
  }
  if (
    d.totalMarks !== undefined &&
    (!Number.isInteger(d.totalMarks) || d.totalMarks < 1 || d.totalMarks > 1000)
  )
    return "Total marks must be a whole number from 1 to 1000.";
  if (
    d.durationMinutes !== undefined &&
    d.durationMinutes !== null &&
    (!Number.isInteger(d.durationMinutes) || d.durationMinutes < 1 || d.durationMinutes > 600)
  )
    return "The time limit must be a whole number of minutes from 1 to 600.";
  if (
    d.maxAttempts !== undefined &&
    (!Number.isInteger(d.maxAttempts) || d.maxAttempts < 1 || d.maxAttempts > 20)
  )
    return "Attempts must be a whole number from 1 to 20.";
  if (
    d.passMarkPercent !== undefined &&
    d.passMarkPercent !== null &&
    (!Number.isInteger(d.passMarkPercent) || d.passMarkPercent < 1 || d.passMarkPercent > 100)
  )
    return "The pass mark must be a whole percentage from 1 to 100.";
  if (d.instructions !== undefined && d.instructions !== null && d.instructions.length > 5000)
    return "Instructions can be up to 5000 characters.";
  for (const [label, v] of [
    ["scheduled", d.scheduledAt],
    ["opening", d.opensAt],
    ["closing", d.closesAt],
  ] as const) {
    if (v !== undefined && v !== null && Number.isNaN(v.getTime()))
      return `The ${label} time is not a valid date.`;
  }
  if (ctx.creating && d.type && ["CAT", "FINAL_EXAM"].includes(d.type) && !d.durationMinutes)
    return "A CAT or final exam needs a time limit.";
  if (
    ctx.creating &&
    d.type &&
    isSummative(d.type) &&
    d.scheduledAt &&
    d.scheduledAt.getTime() < ctx.now.getTime() - 5 * MIN
  )
    return "A CAT or final exam cannot be scheduled in the past.";
  if (d.opensAt && d.closesAt && d.closesAt <= d.opensAt)
    return "The closing time must be after the opening time.";
  if (
    d.scheduledAt &&
    d.closesAt &&
    d.durationMinutes &&
    d.type &&
    d.type !== "FORMATIVE_QUIZ" &&
    d.closesAt.getTime() < d.scheduledAt.getTime() + d.durationMinutes * MIN
  )
    return "The closing time is before the sitting would end (start plus time limit).";
  return null;
}

export type ExistingAssessment = {
  totalMarks: number;
  durationMinutes: number | null;
  maxAttempts: number;
  scheduledAt: Date | null;
  opensAt: Date | null;
  closesAt: Date | null;
};

/**
 * EXM007/008: once anyone has sat the assessment, marks and time limit are frozen (changing them would change what was already
 * marked), attempts can only go up, and the window can only be extended — never pulled earlier than something already sat.
 */
export function editLockProblem(
  patch: AssessmentDraft,
  existing: ExistingAssessment,
  submissionCount: number,
): string | null {
  if (submissionCount === 0) return null;
  if (patch.totalMarks !== undefined && patch.totalMarks !== existing.totalMarks)
    return "Students have already sat this assessment, so its total marks are locked.";
  if (
    patch.durationMinutes !== undefined &&
    (patch.durationMinutes ?? null) !== existing.durationMinutes
  )
    return "Students have already sat this assessment, so its time limit is locked.";
  if (patch.maxAttempts !== undefined && patch.maxAttempts < existing.maxAttempts)
    return "Attempts cannot be reduced once students have sat the assessment.";
  if (
    patch.scheduledAt !== undefined &&
    (patch.scheduledAt?.getTime() ?? null) !== (existing.scheduledAt?.getTime() ?? null)
  )
    return "The sitting time is locked once students have sat the assessment.";
  if (
    patch.opensAt !== undefined &&
    (patch.opensAt?.getTime() ?? null) !== (existing.opensAt?.getTime() ?? null)
  )
    return "The opening time is locked once students have sat the assessment.";
  if (
    patch.closesAt !== undefined &&
    existing.closesAt &&
    (!patch.closesAt || patch.closesAt < existing.closesAt)
  )
    return "The closing time can only be moved later once students have sat the assessment.";
  return null;
}

// ------------------------------------------------------------------------------------------------------------ deadlines

/** When an attempt must end: the sitting's end for a fixed sitting (plus any extension), else start + time limit. Accommodation minutes are added to either. */
export function attemptEndsAt(
  a: SittingInput,
  startedAt: Date,
  extraMinutes: number,
  extendedCloseAt?: Date | null,
): Date | null {
  const extra = Math.max(0, extraMinutes) * MIN;
  const end = isFixedSitting(a) ? quizClosesAt(a) : null;
  if (end) return new Date(Math.max(end.getTime(), extendedCloseAt?.getTime() ?? 0) + extra);
  if (!a.durationMinutes) return null;
  return new Date(startedAt.getTime() + a.durationMinutes * MIN + extra);
}

/**
 * The latest moment a student may submit. A fixed sitting's close is pushed back by the student's own approved extra time; before
 * this, the submit check used the bare close time, so a student with an accommodation could be given extra minutes on screen and then refused.
 */
export function effectiveCloseAt(
  a: SittingInput,
  extraMinutes: number,
  extendedCloseAt?: Date | null,
): Date | null {
  const base = quizClosesAt(a);
  const candidates = [
    base
      ? new Date(
          base.getTime() + (isFixedSitting(a) || a.closesAt ? Math.max(0, extraMinutes) * MIN : 0),
        )
      : null,
    extendedCloseAt ?? null,
  ].filter((x): x is Date => !!x);
  if (!candidates.length) return null;
  return new Date(Math.max(...candidates.map((d) => d.getTime())));
}

// ------------------------------------------------------------------------------------------------------------ marks

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** A mark must be a finite number from 0 to what the work is out of. */
export function markProblem(score: unknown, outOf: number | null): string | null {
  if (typeof score !== "number" || !Number.isFinite(score)) return "Enter a mark.";
  if (score < 0) return "A mark cannot be negative.";
  if (outOf !== null && score > outOf) return `The mark cannot be more than ${outOf}.`;
  return null;
}

export type MarkSlot = { markerNumber: number; markerId: string };

/**
 * EXM028: double marking only means something if the two marks are independent. The second marker must be a different person
 * from the first, and a slot belongs to the person who filled it — nobody else may overwrite it (examination office excepted).
 */
export function markerSlotProblem(
  existing: readonly MarkSlot[],
  markerNumber: number,
  markerId: string,
  role: string,
): string | null {
  const other = existing.find((m) => m.markerNumber !== markerNumber);
  if (other && other.markerId === markerId)
    return "The two marks must come from two different markers.";
  const own = existing.find((m) => m.markerNumber === markerNumber);
  if (own && own.markerId !== markerId && !["EXAMINATION_OFFICER", "SUPER_ADMIN"].includes(role))
    return `Marker ${markerNumber}'s mark was recorded by someone else and only they can change it.`;
  return null;
}

export const DIVERGENCE_FRACTION = 0.15;

/** EXM029: two marks need moderation when they differ by more than 15% of the total marks. */
export function needsModeration(m1: number, m2: number, totalMarks: number): boolean {
  return Math.abs(m1 - m2) > totalMarks * DIVERGENCE_FRACTION;
}

export type ModerationState = { needed: boolean; resolved: boolean };

// ------------------------------------------------------------------------------------------------------------ approval

export type ReadinessFacts = {
  submissionCount: number;
  ungradedCount: number;
  unresolvedModerationCount: number;
  pendingAmendmentCount: number;
  openIncidentCount: number;
  integrityFlaggedUnreviewedCount: number;
};

/**
 * EXM030: what stands between an assessment and examination-office approval. Blockers stop it; warnings are shown.
 * Before this, an assessment with no submissions at all could be "submitted for approval" and approved, and a pair of markers
 * who disagreed by more than the threshold could be skipped past because the submission already carried a score.
 */
export function approvalReadiness(f: ReadinessFacts): {
  ready: boolean;
  blockers: string[];
  warnings: string[];
} {
  const blockers: string[] = [];
  const warnings: string[] = [];
  if (f.submissionCount === 0) blockers.push("There are no submissions to approve.");
  if (f.ungradedCount > 0) blockers.push(`${f.ungradedCount} submission(s) are still ungraded.`);
  if (f.unresolvedModerationCount > 0)
    blockers.push(
      `${f.unresolvedModerationCount} submission(s) have markers who disagree by more than ${Math.round(DIVERGENCE_FRACTION * 100)}% and need moderation.`,
    );
  if (f.pendingAmendmentCount > 0)
    blockers.push(`${f.pendingAmendmentCount} results amendment(s) are waiting for a decision.`);
  if (f.openIncidentCount > 0)
    warnings.push(`${f.openIncidentCount} exam incident(s) are still open.`);
  if (f.integrityFlaggedUnreviewedCount > 0)
    warnings.push(`${f.integrityFlaggedUnreviewedCount} submission(s) are flagged for similarity.`);
  return { ready: blockers.length === 0, blockers, warnings };
}

/** Submissions whose two marks diverge and that nobody has resolved (a resolved one carries a moderator's final mark after the two markers'). */
export function unresolvedModeration(
  rows: {
    id: string;
    score: number | null;
    gradedById: string | null;
    marks: { markerNumber: number; score: number; markerId: string }[];
  }[],
  totalMarks: number,
): string[] {
  const out: string[] = [];
  for (const r of rows) {
    const m1 = r.marks.find((m) => m.markerNumber === 1);
    const m2 = r.marks.find((m) => m.markerNumber === 2);
    if (!m1 || !m2 || !needsModeration(m1.score, m2.score, totalMarks)) continue;
    const resolvedByModerator =
      r.score !== null &&
      r.gradedById !== null &&
      r.gradedById !== m1.markerId &&
      r.gradedById !== m2.markerId;
    if (!resolvedByModerator) out.push(r.id);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------------------ statistics & export

export type StatsRow = { studentUserId: string; score: number | null };

/** EXM039: statistics against the assessment's own pass mark (or the institution's), never a hard-coded 50%. */
export function assessmentStats(
  rows: readonly StatsRow[],
  totalMarks: number,
  passMarkPercent: number,
) {
  const graded = rows.filter((r) => r.score !== null && totalMarks > 0);
  const percents = graded.map((r) => ((r.score as number) / totalMarks) * 100);
  const s = scoreStats(percents, passMarkPercent);
  const buckets = [0, 20, 40, 60, 80, 100];
  const distribution = buckets.slice(0, -1).map((low, i) => {
    const high = buckets[i + 1];
    return {
      range: `${low}-${high}%`,
      count: percents.filter((p) => p >= low && p < (high === 100 ? 100.0001 : high)).length,
    };
  });
  return {
    submissionCount: rows.length,
    gradedCount: graded.length,
    ungradedCount: rows.length - graded.length,
    passMarkPercent,
    ...s,
    distribution,
  };
}

/** CSV fields that start with = + - @ are prefixed so a spreadsheet does not run them as formulas. */
export function csvCell(v: string | number | null | undefined): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export type BoardRow = {
  studentNumber: string | null;
  studentName: string;
  score: number | null;
  totalMarks: number;
  moderated: boolean;
  amended: boolean;
  integrityFlag: boolean;
};

/** EXM046: the examination-board export — one row per candidate, ordered by student number, with the pass line shown. */
export function buildBoardCsv(rows: readonly BoardRow[], passMarkPercent: number): string {
  const head = [
    "studentNumber",
    "studentName",
    "score",
    "totalMarks",
    "percentage",
    "outcome",
    "moderated",
    "amended",
    "integrityFlag",
  ].join(",");
  const sorted = [...rows].sort(
    (a, b) =>
      (a.studentNumber ?? "~").localeCompare(b.studentNumber ?? "~") ||
      a.studentName.localeCompare(b.studentName),
  );
  const lines = sorted.map((r) => {
    const pct =
      r.score === null || r.totalMarks <= 0 ? null : round2((r.score / r.totalMarks) * 100);
    const outcome = pct === null ? "ungraded" : pct >= passMarkPercent ? "pass" : "fail";
    return [
      csvCell(r.studentNumber),
      csvCell(r.studentName),
      csvCell(r.score),
      csvCell(r.totalMarks),
      csvCell(pct),
      outcome,
      r.moderated ? "yes" : "no",
      r.amended ? "yes" : "no",
      r.integrityFlag ? "yes" : "no",
    ].join(",");
  });
  return [head, ...lines].join("\n") + "\n";
}

// ------------------------------------------------------------------------------------------------------------ sessions

export type SessionView = { startedAt: Date; endedAt: Date | null };

/** EXM044: what an invigilator sees for one candidate right now. */
export function sessionStatus(
  s: SessionView | null,
  deadline: Date | null,
  submitted: boolean,
  now: Date,
): "not_started" | "in_progress" | "overdue" | "submitted" | "ended" {
  if (!s) return submitted ? "submitted" : "not_started";
  if (s.endedAt) return submitted ? "submitted" : "ended";
  if (deadline && now > deadline) return "overdue";
  return "in_progress";
}

/** EXM024: activity-log limits (an open session cannot be used to fill the table). */
export const MAX_ACTIVITY_EVENTS_PER_SESSION = 2000;
export const MAX_SECURITY_CHECKS_PER_SESSION = 20;
export const ACTIVITY_EVENT_TYPES = [
  "tab_hidden",
  "tab_visible",
  "fullscreen_exit",
  "copy",
  "paste",
] as const;
export const SECURITY_RETENTION_DAYS = 365;

/** Client-supplied environment details are bounded and stripped of control characters before storage. */
export function cleanClientText(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, max) : "";
}
export function cleanDimension(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 && n < 20000 ? Math.round(n) : undefined;
}

// ------------------------------------------------------------------------------------------------------------ appeals

export const EXAM_APPEAL_WINDOW_DAYS = 14;
export const APPEAL_OUTCOMES = ["upheld", "partially_upheld", "dismissed"] as const;

/** EXM034: can this student appeal this result now? */
export function appealProblem(f: {
  resultsPublished: boolean;
  publishedAt: Date | null;
  now: Date;
  hasOpenAppeal: boolean;
  ownsSubmission: boolean;
}): string | null {
  if (!f.ownsSubmission) return "You can only appeal your own result.";
  if (!f.resultsPublished) return "Results for this assessment have not been published yet.";
  if (f.hasOpenAppeal) return "You already have an open appeal for this result.";
  if (
    f.publishedAt &&
    f.now.getTime() > f.publishedAt.getTime() + EXAM_APPEAL_WINDOW_DAYS * 86_400_000
  )
    return `The ${EXAM_APPEAL_WINDOW_DAYS}-day appeal window for this result has closed.`;
  return null;
}

/** ASN054: can this student ask for a review of this assignment mark now? The window runs from the moment the mark became visible. */
export function assignmentAppealProblem(f: {
  ownsSubmission: boolean;
  isDraft: boolean;
  graded: boolean;
  gradesVisible: boolean;
  visibleSince: Date | null;
  now: Date;
  hasOpenAppeal: boolean;
}): string | null {
  if (!f.ownsSubmission) return "You can only ask for a review of your own work.";
  if (f.isDraft) return "Hand your work in before asking for a review.";
  if (!f.graded) return "This work has not been marked yet.";
  if (!f.gradesVisible) return "Your result has not been released yet.";
  if (f.hasOpenAppeal) return "You already have an open review request for this assignment.";
  if (
    f.visibleSince &&
    f.now.getTime() > f.visibleSince.getTime() + EXAM_APPEAL_WINDOW_DAYS * 86_400_000
  )
    return `The ${EXAM_APPEAL_WINDOW_DAYS}-day window to ask for a review has closed.`;
  return null;
}

/** ASN054: the moment an assignment mark became visible to students — the release time for held grades, otherwise the marking time. */
export function assignmentVisibleSince(
  a: { holdGrades: boolean; gradesReleasedAt: Date | null; gradesReleaseAt: Date | null },
  gradedAt: Date | null,
): Date | null {
  if (!a.holdGrades) return gradedAt;
  return a.gradesReleasedAt ?? a.gradesReleaseAt ?? null;
}

/** APL001: the person who decides a review must not be the one who marked the work, nor the student who asked for it. */
export function appealReviewerConflict(f: {
  deciderId: string;
  markerId: string | null;
  studentUserId: string;
}): string | null {
  if (f.deciderId === f.studentUserId) return "You cannot decide your own appeal.";
  if (f.markerId && f.deciderId === f.markerId)
    return "You marked this work, so another reviewer must decide the appeal.";
  return null;
}

export function appealDecisionProblem(
  d: { outcome: string; proposedScore?: number | null; decision: string },
  f: { totalMarks: number; currentScore: number | null },
): string | null {
  if (!(APPEAL_OUTCOMES as readonly string[]).includes(d.outcome))
    return "Choose an outcome: upheld, partially upheld or dismissed.";
  if (d.decision.trim().length < 5)
    return "Write the reasons for the decision (at least 5 characters).";
  if (d.outcome !== "dismissed") {
    if (typeof d.proposedScore !== "number" || !Number.isFinite(d.proposedScore))
      return "An upheld appeal needs the corrected mark.";
    if (d.proposedScore < 0 || d.proposedScore > f.totalMarks)
      return `The corrected mark must be between 0 and ${f.totalMarks}.`;
    if (f.currentScore !== null && d.proposedScore === f.currentScore)
      return "The corrected mark is the same as the current mark.";
  }
  return null;
}

// ------------------------------------------------------------------------------------------------------------ legacy MCQ

/**
 * The older /submissions/mcq endpoint scored `correct / questions found` against totalMarks, so a response list that repeated one
 * question (or named questions from another unit) could push the score above the total. The route now shares the answers path;
 * this is kept for the pure check that a mark never exceeds the total.
 */
export function boundedScore(raw: number, totalMarks: number): number {
  if (!Number.isFinite(raw)) return 0;
  return Math.min(totalMarks, Math.max(0, round2(raw)));
}

export { quizOpensAt };

/** Who must be told when an appeal is filed. Mirrors the decision gates in routes/appeals.ts. */
export function appealRecipientRoles(type: string): string[] {
  if (type === "fee") return ["FINANCE_OFFICER", "REGISTRAR"];
  if (type === "examination" || type === "grade") return ["EXAMINATION_OFFICER", "REGISTRAR"];
  return ["REGISTRAR", "EXAMINATION_OFFICER"];
}
