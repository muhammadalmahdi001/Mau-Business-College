// A7 — pure access and visibility rules for assignments (ASN031, ASN038, ASN043, ASN047, ASN033). No database, so they can be unit-tested.

export type GradeVisibility = {
  holdGrades: boolean;
  gradesReleasedAt: Date | null;
  gradesReleaseAt?: Date | null;
};

/** ASN037/047 — may the student see marks and feedback yet? Held grades appear when released by hand or when the scheduled time arrives. */
export function gradesVisibleAt(a: GradeVisibility, now: Date = new Date()): boolean {
  if (!a.holdGrades) return true;
  if (a.gradesReleasedAt) return true;
  return !!a.gradesReleaseAt && a.gradesReleaseAt.getTime() <= now.getTime();
}

/** ASN047 — a scheduled release only makes sense for held grades, and must not be in the past when it is set. */
export function checkGradeSchedule(input: {
  holdGrades: boolean;
  gradesReleaseAt: Date | null;
  now?: Date;
  changed?: boolean;
}): string | null {
  if (!input.gradesReleaseAt) return null;
  if (!input.holdGrades)
    return 'Turn on "Hold grades" to schedule a release time — otherwise grades are visible straight away.';
  if (
    input.changed !== false &&
    input.gradesReleaseAt.getTime() < (input.now ?? new Date()).getTime() - 60_000
  )
    return "The grade release time must be in the future.";
  return null;
}

export type FileRef = {
  studentUserId: string;
  groupId: string | null;
  fileAssetIds: string[];
  feedbackAssetIds: string[];
  assignment: ({ courseId: string } & GradeVisibility) | null;
};

/**
 * ASN031 — who may open one stored file? Its uploader, an administrator, the course's staff, and the students the work belongs to:
 * the author and — for group work — every member of the group (before this, only whichever member's row the database returned first).
 * Feedback files stay hidden from students until their grade is visible.
 */
export function canOpenAssignmentFile(o: {
  userId: string;
  assetId: string;
  ownerUserId: string;
  isAdmin: boolean;
  refs: FileRef[];
  myGroupIds: ReadonlySet<string>;
  staffCourseIds: ReadonlySet<string>;
  now?: Date;
}): boolean {
  if (o.isAdmin || o.ownerUserId === o.userId) return true;
  const now = o.now ?? new Date();
  for (const r of o.refs) {
    if (!r.assignment) continue;
    if (o.staffCourseIds.has(r.assignment.courseId)) return true;
    const mine = r.studentUserId === o.userId || (!!r.groupId && o.myGroupIds.has(r.groupId));
    if (!mine) continue;
    if (r.fileAssetIds.includes(o.assetId)) return true;
    if (r.feedbackAssetIds.includes(o.assetId) && gradesVisibleAt(r.assignment, now)) return true;
  }
  return false;
}

type RawSubmission = {
  id: string;
  assignmentId: string | null;
  isDraft: boolean;
  textAnswer: string | null;
  fileAssetIds: string[];
  submittedAt: Date;
  isLate: boolean;
  lateMinutes: number | null;
  versionCount: number;
  needsRegrade: boolean;
  groupId: string | null;
  aiAssisted: boolean;
  score: number | null;
  rawScore: number | null;
  latePenaltyPct: number | null;
  feedback: string | null;
  criteriaScores: unknown;
  competencyResult: string | null;
  annotations: unknown;
  feedbackAssetIds: string[];
  gradedAt: Date | null;
};

/**
 * ASN038/043 — what a student may read about their own submission. Marker identity is never included, and while grades are held
 * nothing about the mark (score, rubric breakdown, feedback, annotations, feedback files) is returned — only that it has been marked.
 */
export function studentSubmissionView(sub: RawSubmission | null, visible: boolean) {
  if (!sub) return null;
  const base = {
    id: sub.id,
    assignmentId: sub.assignmentId,
    isDraft: sub.isDraft,
    textAnswer: sub.textAnswer,
    fileAssetIds: sub.fileAssetIds,
    submittedAt: sub.submittedAt,
    isLate: sub.isLate,
    lateMinutes: sub.lateMinutes,
    versionCount: sub.versionCount,
    needsRegrade: sub.needsRegrade,
    groupId: sub.groupId,
    aiAssisted: sub.aiAssisted,
    graded: sub.score !== null,
    gradeWithheld: sub.score !== null && !visible,
  };
  if (!visible || sub.score === null) return base;
  return {
    ...base,
    score: sub.score,
    rawScore: sub.rawScore,
    latePenaltyPct: sub.latePenaltyPct,
    feedback: sub.feedback,
    criteriaScores: sub.criteriaScores,
    competencyResult: sub.competencyResult,
    annotations: sub.annotations,
    feedbackAssetIds: sub.feedbackAssetIds,
    gradedAt: sub.gradedAt,
  };
}

export type PeerReviewVerdict =
  | { ok: true }
  | { ok: false; status: 400 | 403 | 404 | 409; message: string };

/** ASN033 — may this person leave a peer review on this submission? Course peers and teaching staff only, on handed-in assignment work, once each. */
export function peerReviewVerdict(o: {
  reviewerId: string;
  reviewerIsStaff: boolean;
  reviewerEnrolled: boolean;
  reviewerGroupIds: ReadonlySet<string>;
  submission: {
    studentUserId: string;
    isDraft: boolean;
    assignmentId: string | null;
    groupId: string | null;
  } | null;
  alreadyReviewed: boolean;
}): PeerReviewVerdict {
  const s = o.submission;
  if (!s || s.isDraft || !s.assignmentId)
    return { ok: false, status: 404, message: "Submission not found." };
  if (s.studentUserId === o.reviewerId || (!!s.groupId && o.reviewerGroupIds.has(s.groupId)))
    return {
      ok: false,
      status: 400,
      message: "You can't peer-review your own (or your group's) submission.",
    };
  if (!o.reviewerIsStaff && !o.reviewerEnrolled)
    return {
      ok: false,
      status: 403,
      message: "Only students on the same course can peer-review this work.",
    };
  if (o.alreadyReviewed)
    return { ok: false, status: 409, message: "You have already reviewed this submission." };
  return { ok: true };
}

// ---------------------------------------------------------------- ASN027 resubmission invitations
/** The later of two optional dates (an approved extension and an invitation to resubmit both move the deadline for one student). */
export function laterOf(a: Date | null | undefined, b: Date | null | undefined): Date | null {
  if (a && b) return a.getTime() >= b.getTime() ? a : b;
  return a ?? b ?? null;
}

export const MAX_EXTRA_ATTEMPTS = 10;
export const DEFAULT_RESUBMIT_DAYS = 14;

/**
 * ASN027 — a trainer invites ONE student (or group) to hand in again. Before, this raised the attempt limit for the whole assignment
 * and could not reopen a closed deadline. Now it adds attempts and a reopen date to that submission only.
 */
export function inviteResubmission(
  current: { extraAttempts: number; resubmitUntil: Date | null },
  input: { extraAttempts: number; days?: number },
  now: Date = new Date(),
): { extraAttempts: number; resubmitUntil: Date } {
  const days = Math.min(60, Math.max(1, Math.round(input.days ?? DEFAULT_RESUBMIT_DAYS)));
  const until = new Date(now.getTime() + days * 86_400_000);
  return {
    extraAttempts: Math.min(
      MAX_EXTRA_ATTEMPTS,
      Math.max(0, current.extraAttempts) + Math.max(1, Math.round(input.extraAttempts)),
    ),
    resubmitUntil: laterOf(
      current.resubmitUntil && current.resubmitUntil > now ? current.resubmitUntil : null,
      until,
    ) as Date,
  };
}
