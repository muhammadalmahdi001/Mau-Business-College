// A34 — pure rules for the quality-assurance cluster (QA007,008,009,012,013,014,020,021,022,027,028,029). No prisma import.
const DAY = 86_400_000;
const round1 = (n: number) => Math.round(n * 10) / 10;

// ================================================================= review kinds (QA008/009/012/013/014/020)
export type ReviewKind =
  | "moderation"
  | "rubric"
  | "resource_quality"
  | "accessibility"
  | "integrity_policy"
  | "course_review"
  | "external_examiner";
export type KindSpec = {
  kind: ReviewKind;
  subjectTypes: string[];
  checklist: string[];
  roles: string[];
  dueDays: number;
  label: string;
};
const QA_ROLES = [
  "QA_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "EXAMINATION_OFFICER",
  "EXTERNAL_EXAMINER",
  "PRINCIPAL",
  "SUPER_ADMIN",
];
export const KINDS: Record<ReviewKind, KindSpec> = {
  moderation: {
    kind: "moderation",
    label: "Marking-guide moderation",
    subjectTypes: ["marking_guide"],
    checklist: [
      "covers_all_outcomes",
      "marks_sum_to_total",
      "model_answers_clear",
      "alternative_answers_considered",
      "consistent_with_rubric",
    ],
    roles: [
      "QA_OFFICER",
      "DEPARTMENT_HEAD",
      "PROGRAMME_COORDINATOR",
      "EXAMINATION_OFFICER",
      "EXTERNAL_EXAMINER",
      "TRAINER",
      "SUPER_ADMIN",
    ],
    dueDays: 7,
  },
  rubric: {
    kind: "rubric",
    label: "Rubric review",
    subjectTypes: ["rubric"],
    checklist: [
      "criteria_observable",
      "levels_distinct",
      "weights_balanced",
      "aligned_to_outcomes",
      "understandable_to_learners",
    ],
    roles: ["QA_OFFICER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "TRAINER", "SUPER_ADMIN"],
    dueDays: 7,
  },
  resource_quality: {
    kind: "resource_quality",
    label: "Learning-resource quality review",
    subjectTypes: ["lesson", "library_resource"],
    checklist: [
      "accurate",
      "current",
      "copyright_cleared",
      "aligned_to_outcomes",
      "well_structured",
    ],
    roles: QA_ROLES.concat("TRAINER"),
    dueDays: 10,
  },
  accessibility: {
    kind: "accessibility",
    label: "Accessibility review",
    subjectTypes: ["lesson", "library_resource", "question", "assessment"],
    checklist: [
      "text_alternatives",
      "readable_structure",
      "contrast_and_colour",
      "captions_or_transcripts",
      "keyboard_and_screen_reader",
    ],
    roles: QA_ROLES,
    dueDays: 10,
  },
  course_review: {
    kind: "course_review",
    label: "Course review",
    subjectTypes: ["course"],
    checklist: [
      "outcomes_covered",
      "content_current",
      "assessments_aligned",
      "learner_feedback_acted_on",
      "accessible_and_inclusive",
    ],
    roles: [
      "QA_OFFICER",
      "DEPARTMENT_HEAD",
      "PROGRAMME_COORDINATOR",
      "EXAMINATION_OFFICER",
      "PRINCIPAL",
      "DEPUTY_PRINCIPAL",
      "SUPER_ADMIN",
    ],
    dueDays: 21,
  }, // A35 FDB019
  external_examiner: {
    kind: "external_examiner",
    label: "External examiner report",
    subjectTypes: ["course", "assessment"],
    checklist: [
      "standards_appropriate",
      "marking_consistent",
      "feedback_to_learners_adequate",
      "assessment_fit_for_outcomes",
      "no_discrepancies_unresolved",
    ],
    roles: ["EXTERNAL_EXAMINER", "QA_OFFICER", "EXAMINATION_OFFICER", "SUPER_ADMIN"],
    dueDays: 30,
  }, // A35 EXT014
  integrity_policy: {
    kind: "integrity_policy",
    label: "Academic-integrity policy review",
    subjectTypes: ["policy"],
    checklist: [
      "definitions_clear",
      "penalties_proportionate",
      "appeals_route_stated",
      "evidence_standard_stated",
      "consistent_with_regulator",
    ],
    roles: ["QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "AUDITOR", "SUPER_ADMIN"],
    dueDays: 14,
  },
};
export const isKind = (k: string): k is ReviewKind => k in KINDS;
export const MAX_OPEN_PER_SUBJECT = 3;
export const REVIEWER_WORKLOAD_CAP = 10;

export function assignProblem(i: {
  kind: string;
  subjectType: string;
  reviewerId: string;
  ownerId: string | null;
  reviewerRole: string;
  openForSubject: number;
  openForReviewer: number;
  alreadyAssigned: boolean;
}): string | null {
  if (!isKind(i.kind)) return "Unknown kind of review.";
  const k = KINDS[i.kind];
  if (!k.subjectTypes.includes(i.subjectType))
    return `${k.label} applies to: ${k.subjectTypes.join(", ")}.`;
  if (i.ownerId && i.reviewerId === i.ownerId) return "A reviewer can't review their own work.";
  if (!k.roles.includes(i.reviewerRole))
    return `A ${i.reviewerRole.toLowerCase().replace(/_/g, " ")} can't do this kind of review.`;
  if (i.alreadyAssigned) return "That reviewer already has this review open.";
  if (i.openForSubject >= MAX_OPEN_PER_SUBJECT)
    return `At most ${MAX_OPEN_PER_SUBJECT} reviews can be open on one item at a time.`;
  if (i.openForReviewer >= REVIEWER_WORKLOAD_CAP)
    return `That reviewer already has ${REVIEWER_WORKLOAD_CAP} open reviews.`;
  return null;
}
export function dueProblem(due: Date | null, now: Date): string | null {
  if (!due) return null;
  if (Number.isNaN(due.getTime())) return "That due date is not valid.";
  if (due.getTime() < now.getTime() - 60_000) return "A due date can't be in the past.";
  if (due.getTime() - now.getTime() > 90 * DAY)
    return "A review can't be due more than 90 days ahead.";
  return null;
}
export const defaultDue = (kind: ReviewKind, now: Date) =>
  new Date(now.getTime() + KINDS[kind].dueDays * DAY);

export type Finding = {
  item: string;
  severity: "minor" | "major" | "blocker";
  status: "open" | "fixed" | "accepted";
  detail?: string;
};
export function findingsProblem(f: unknown): string | null {
  if (f === undefined || f === null) return null;
  if (!Array.isArray(f)) return "Findings must be a list.";
  if (f.length > 50) return "At most 50 findings per review.";
  for (const x of f as Finding[]) {
    if (!x?.item || typeof x.item !== "string" || x.item.length > 120)
      return "Each finding needs a short item name.";
    if (!["minor", "major", "blocker"].includes(x.severity))
      return "A finding's severity must be minor, major or blocker.";
    if (x.status && !["open", "fixed", "accepted"].includes(x.status))
      return "A finding's status must be open, fixed or accepted.";
  }
  return null;
}
export const openFindings = (f: Finding[] | null | undefined) =>
  (f ?? []).filter((x) => (x.status ?? "open") === "open");

/** The checklist outcome: every item answered; a failed item (or an open major/blocker finding) means changes are needed and the note must say what. */
export function reviewOutcome(
  kind: ReviewKind,
  checklist: Record<string, boolean>,
  note: string | null,
  findings: Finding[] | null = null,
): { outcome: "approved" | "changes_requested"; problem: string | null; failed: string[] } {
  const spec = KINDS[kind];
  const missing = spec.checklist.filter((c) => typeof checklist?.[c] !== "boolean");
  if (missing.length)
    return {
      outcome: "changes_requested",
      problem: `Answer every checklist item (missing: ${missing.join(", ")}).`,
      failed: [],
    };
  const failed = spec.checklist.filter((c) => checklist[c] === false);
  const blockers = openFindings(findings).filter((f) => f.severity !== "minor");
  if ((failed.length || blockers.length) && (note ?? "").trim().length < 10)
    return {
      outcome: "changes_requested",
      problem: "Explain what needs to change (at least 10 characters).",
      failed,
    };
  return {
    outcome: failed.length || blockers.length ? "changes_requested" : "approved",
    problem: null,
    failed,
  };
}
/** Accessibility: a review can only close as approved when no major or blocker finding is still open. */
export function canCloseAccessibility(findings: Finding[] | null): {
  ok: boolean;
  blocking: Finding[];
} {
  const blocking = openFindings(findings).filter((f) => f.severity !== "minor");
  return { ok: blocking.length === 0, blocking };
}

// ---- overdue / reminders / escalation (QA021)
type Due = {
  status: string;
  dueAt: Date | null;
  remindedAt: Date | null;
  escalatedAt: Date | null;
};
export const isOpen = (s: string) => s === "assigned";
export const isOverdue = (r: Due, now: Date) =>
  isOpen(r.status) && !!r.dueAt && r.dueAt.getTime() < now.getTime();
export const daysOverdue = (r: Due, now: Date) =>
  isOverdue(r, now) ? Math.floor((now.getTime() - r.dueAt!.getTime()) / DAY) : 0;
/** Reminder when due within 24 h or overdue, never more often than every 24 h. */
export function reminderDue(r: Due, now: Date): boolean {
  if (!isOpen(r.status) || !r.dueAt) return false;
  if (r.remindedAt && now.getTime() - r.remindedAt.getTime() < DAY) return false;
  return r.dueAt.getTime() - now.getTime() <= DAY;
}
/** Escalate to the assigner once, when a review is more than 3 days late. */
export const escalationDue = (r: Due, now: Date) =>
  isOverdue(r, now) && !r.escalatedAt && daysOverdue(r, now) >= 3;
export function deadlineSummary(rows: (Due & { reviewerId: string })[], now: Date) {
  const open = rows.filter((r) => isOpen(r.status));
  const overdue = open.filter((r) => isOverdue(r, now));
  const byReviewer = new Map<string, number>();
  for (const r of overdue) byReviewer.set(r.reviewerId, (byReviewer.get(r.reviewerId) ?? 0) + 1);
  return {
    open: open.length,
    overdue: overdue.length,
    dueSoon: open.filter(
      (r) => !isOverdue(r, now) && r.dueAt && r.dueAt.getTime() - now.getTime() <= 3 * DAY,
    ).length,
    noDueDate: open.filter((r) => !r.dueAt).length,
    worstOverdueDays: overdue.reduce((m, r) => Math.max(m, daysOverdue(r, now)), 0),
    overdueByReviewer: [...byReviewer]
      .map(([reviewerId, count]) => ({ reviewerId, count }))
      .sort((a, b) => b.count - a.count),
  };
}

// ================================================================= QA009 rubric / QA008 guide automatic checks
export type RubricCriterion = { name: string; description?: string; maxMarks: number };
export function rubricProblems(
  c: unknown,
  totalMarks?: number | null,
): { errors: string[]; warnings: string[] } {
  const errors: string[] = [],
    warnings: string[] = [];
  if (!Array.isArray(c) || c.length === 0)
    return { errors: ["The rubric has no criteria."], warnings };
  const list = c as RubricCriterion[];
  const names = new Set<string>();
  let sum = 0;
  for (const x of list) {
    if (!x?.name?.trim()) {
      errors.push("A criterion has no name.");
      continue;
    }
    if (names.has(x.name.trim().toLowerCase()))
      errors.push(`The criterion "${x.name}" appears twice.`);
    names.add(x.name.trim().toLowerCase());
    if (!Number.isFinite(x.maxMarks) || x.maxMarks <= 0)
      errors.push(`"${x.name}" needs marks above zero.`);
    else sum += x.maxMarks;
    if (!x.description || x.description.trim().length < 10)
      warnings.push(`"${x.name}" has no description a learner could understand.`);
  }
  if (totalMarks && Math.abs(sum - totalMarks) > 1e-9)
    errors.push(`The criteria add up to ${sum} marks but the assignment is out of ${totalMarks}.`);
  if (list.length === 1) warnings.push("A single criterion can't show where a learner lost marks.");
  const top = Math.max(...list.map((x) => x.maxMarks || 0));
  if (sum > 0 && list.length > 1 && top / sum > 0.6)
    warnings.push("One criterion carries more than 60% of the marks.");
  return { errors, warnings };
}
export type GuideRow = { id?: string; text?: string; guidance?: string; marks: number };
export function guideChecks(
  items: unknown,
  totalMarks: number,
): { errors: string[]; warnings: string[]; sum: number } {
  const errors: string[] = [],
    warnings: string[] = [];
  if (!Array.isArray(items) || !items.length)
    return { errors: ["The marking guide is empty."], warnings, sum: 0 };
  const rows = items as GuideRow[];
  const sum = rows.reduce((s, r) => s + (Number(r.marks) || 0), 0);
  if (Math.abs(sum - totalMarks) > 1e-9)
    errors.push(`The guide adds up to ${sum} marks but the assignment is out of ${totalMarks}.`);
  rows.forEach((r, i) => {
    if (!(r.text ?? "").trim()) errors.push(`Item ${i + 1} has no description.`);
    if (!(r.guidance ?? "").trim()) warnings.push(`Item ${i + 1} has no marking guidance.`);
  });
  return { errors, warnings, sum };
}
/** A review of a version is stale once the subject has moved on. */
export const isStale = (reviewedVersion: number | null, currentVersion: number) =>
  reviewedVersion !== null && reviewedVersion !== currentVersion;

// ================================================================= QA014 integrity policy cycle
export const POLICY_REVIEW_MONTHS = 12;
export function policyReviewStatus(i: {
  version: number;
  lastReviewedVersion: number | null;
  lastReviewedAt: Date | null;
  now: Date;
  lastOutcome?: string | null;
}): {
  status:
    | "never_reviewed"
    | "version_changed"
    | "changes_pending"
    | "overdue"
    | "due_soon"
    | "current";
  nextDue: Date | null;
} {
  if (!i.lastReviewedAt) return { status: "never_reviewed", nextDue: null };
  const nextDue = new Date(i.lastReviewedAt);
  nextDue.setMonth(nextDue.getMonth() + POLICY_REVIEW_MONTHS);
  if (i.lastReviewedVersion !== i.version) return { status: "version_changed", nextDue };
  if (i.lastOutcome === "changes_requested") return { status: "changes_pending", nextDue };
  if (nextDue.getTime() < i.now.getTime()) return { status: "overdue", nextDue };
  if (nextDue.getTime() - i.now.getTime() < 60 * DAY) return { status: "due_soon", nextDue };
  return { status: "current", nextDue };
}

// ================================================================= QA022 comments
export function commentProblem(body: string): string | null {
  const t = body.trim();
  return t.length < 2
    ? "Write a comment."
    : t.length > 4000
      ? "A comment can be at most 4000 characters."
      : null;
}
export type Comment = {
  id: string;
  parentId: string | null;
  authorId: string;
  body: string;
  resolvedAt: Date | null;
  createdAt: Date;
};
export function buildThreads(cs: Comment[]) {
  const byParent = new Map<string | null, Comment[]>();
  for (const c of cs) byParent.set(c.parentId, [...(byParent.get(c.parentId) ?? []), c]);
  const node = (c: Comment): Comment & { replies: unknown[] } => ({
    ...c,
    replies: (byParent.get(c.id) ?? [])
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(node),
  });
  const roots = (byParent.get(null) ?? [])
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map(node);
  return { threads: roots, open: roots.filter((r) => !r.resolvedAt).length, total: cs.length };
}
export function resolveProblem(
  c: { authorId: string; parentId: string | null; resolvedAt: Date | null },
  actorId: string,
  subjectOwnerId: string | null,
  actorRole: string,
): string | null {
  if (c.parentId) return "Resolve the first comment of a thread, not a reply.";
  if (c.resolvedAt) return "That thread is already resolved.";
  const may =
    c.authorId === actorId ||
    subjectOwnerId === actorId ||
    ["QA_OFFICER", "SUPER_ADMIN", "PRINCIPAL", "REGISTRAR"].includes(actorRole);
  return may
    ? null
    : "Only the author, the owner of the item or a QA officer can resolve a thread.";
}

// ================================================================= QA007 question-bank quality dashboard
export type QuestionHealth = {
  id: string;
  approved: boolean;
  fairness: string | null;
  accessibility: string | null;
  openReports: number;
  pendingReviews: number;
  answered: number;
  pCorrect: number | null;
  discrimination: number | null;
  uses: number;
};
export function questionIssues(q: QuestionHealth): string[] {
  const out: string[] = [];
  if (!q.approved) out.push("not_approved");
  if (q.fairness === "concerns") out.push("fairness_concerns");
  if (q.fairness === null) out.push("no_fairness_review");
  if (q.accessibility === "concerns") out.push("accessibility_concerns");
  if (q.accessibility === null) out.push("no_accessibility_review");
  if (q.openReports > 0) out.push("open_learner_reports");
  if (q.pendingReviews > 0) out.push("review_pending");
  if (q.answered >= 20 && q.pCorrect !== null && q.pCorrect > 0.95) out.push("too_easy");
  if (q.answered >= 20 && q.pCorrect !== null && q.pCorrect < 0.15) out.push("too_hard");
  if (q.answered >= 30 && q.discrimination !== null && q.discrimination < 0.1)
    out.push("poor_discrimination");
  return out;
}
export function bankQuality(qs: QuestionHealth[]) {
  const n = qs.length;
  const withIssues = qs.map((q) => ({ id: q.id, issues: questionIssues(q) }));
  const count = (k: string) => withIssues.filter((x) => x.issues.includes(k)).length;
  const blocking = [
    "fairness_concerns",
    "accessibility_concerns",
    "open_learner_reports",
    "poor_discrimination",
  ];
  const healthy = withIssues.filter((x) => x.issues.length === 0).length;
  const sound = withIssues.filter((x) => !x.issues.some((i) => blocking.includes(i))).length;
  const reviewed = qs.filter((q) => q.fairness !== null && q.accessibility !== null).length;
  return {
    questions: n,
    healthy,
    healthyPercent: n ? round1((healthy / n) * 100) : null,
    noBlockingIssue: sound,
    reviewedBoth: reviewed,
    reviewCoveragePercent: n ? round1((reviewed / n) * 100) : null,
    counts: {
      notApproved: count("not_approved"),
      fairnessConcerns: count("fairness_concerns"),
      accessibilityConcerns: count("accessibility_concerns"),
      openReports: count("open_learner_reports"),
      pendingReviews: count("review_pending"),
      tooEasy: count("too_easy"),
      tooHard: count("too_hard"),
      poorDiscrimination: count("poor_discrimination"),
      neverUsed: qs.filter((q) => q.uses === 0).length,
    },
    worst: withIssues
      .filter((x) => x.issues.length)
      .sort((a, b) => b.issues.length - a.issues.length)
      .slice(0, 10),
  };
}

// ================================================================= QA027/028/029 change approvals
export type ChangeSubject = "curriculum" | "assessment" | "course";
export const CHANGE_SUBJECTS: ChangeSubject[] = ["curriculum", "assessment", "course"];
export const CHANGE_FIELDS: Record<ChangeSubject, string[]> = {
  curriculum: [
    "title",
    "code",
    "semester",
    "creditHours",
    "prerequisiteUnitIds",
    "learningOutcomes",
  ],
  assessment: [
    "title",
    "totalMarks",
    "durationMinutes",
    "maxAttempts",
    "passMarkPercent",
    "scheduledAt",
    "opensAt",
    "closesAt",
    "instructions",
    "gradingMethod",
    "resultVisibility",
  ],
  course: [
    "title",
    "description",
    "category",
    "deliveryMode",
    "workloadHours",
    "capacity",
    "startDate",
    "endDate",
    "language",
    "policies",
    "revision",
  ],
};
export const DEFAULT_STEPS: Record<ChangeSubject, string[]> = {
  curriculum: ["PROGRAMME_COORDINATOR", "QA_OFFICER", "PRINCIPAL"],
  assessment: ["QA_OFFICER", "PRINCIPAL"],
  course: ["DEPARTMENT_HEAD", "QA_OFFICER", "PRINCIPAL"],
};
export const SETTING_KEY = (s: ChangeSubject) => `qa.changeApproval.${s}`;
export const APPROVAL_VALID_DAYS = 30;

export function changeRequestProblem(i: {
  subjectType: string;
  fields: string[];
  title: string;
  summary: string;
  proposal: Record<string, unknown>;
}): string | null {
  if (!CHANGE_SUBJECTS.includes(i.subjectType as ChangeSubject)) return "Unknown kind of change.";
  const allowed = CHANGE_FIELDS[i.subjectType as ChangeSubject];
  if (!i.title.trim() || i.title.length > 120)
    return "Give the change a title of up to 120 characters.";
  if (i.summary.trim().length < 20)
    return "Explain why the change is needed (at least 20 characters).";
  if (!i.fields.length) return "List the fields this change will touch.";
  const bad = i.fields.filter((f) => !allowed.includes(f));
  if (bad.length) return `These fields can't be changed through an approval: ${bad.join(", ")}.`;
  const missing = i.fields.filter((f) => !(f in i.proposal));
  if (missing.length) return `The proposal has no new value for: ${missing.join(", ")}.`;
  const extra = Object.keys(i.proposal).filter((f) => !i.fields.includes(f));
  if (extra.length) return `The proposal changes fields that are not listed: ${extra.join(", ")}.`;
  if (i.subjectType === "assessment") {
    const m = i.proposal.totalMarks;
    if (m !== undefined && (!Number.isInteger(m) || (m as number) < 1))
      return "Total marks must be a whole number above zero.";
    const p = i.proposal.passMarkPercent;
    if (
      p !== undefined &&
      p !== null &&
      (!Number.isInteger(p) || (p as number) < 0 || (p as number) > 100)
    )
      return "The pass mark must be a whole percentage.";
  }
  if (i.subjectType === "curriculum") {
    const s = i.proposal.semester;
    if (s !== undefined && (!Number.isInteger(s) || (s as number) < 1 || (s as number) > 12))
      return "Semester must be 1 to 12.";
    const c = i.proposal.creditHours;
    if (c !== undefined && (!Number.isInteger(c) || (c as number) < 1 || (c as number) > 30))
      return "Credit hours must be 1 to 30.";
  }
  if (i.subjectType === "course") {
    const c = i.proposal.capacity;
    if (c !== undefined && c !== null && (!Number.isInteger(c) || (c as number) < 1))
      return "Capacity must be a whole number above zero.";
  }
  return null;
}
export function stepsFrom(raw: unknown, subject: ChangeSubject): string[] {
  const r = Array.isArray(raw)
    ? raw.filter((x): x is string => typeof x === "string" && /^[A-Z_]+$/.test(x))
    : [];
  const steps = r.length ? r.slice(0, 4) : DEFAULT_STEPS[subject];
  return steps.includes("PRINCIPAL") || steps.includes("SUPER_ADMIN")
    ? steps
    : [...steps.slice(0, 3), "PRINCIPAL"];
}
/** Two-person rule: the requester never decides; nobody decides two steps; the role must match the step (SUPER_ADMIN may stand in, but not for their own request). */
export function stepDecisionProblem(i: {
  steps: string[];
  currentStep: number;
  status: string;
  requestedById: string;
  deciderId: string;
  deciderRole: string;
  priorDeciders: string[];
  outcome: string;
  note: string | null;
}): string | null {
  if (i.status !== "pending") return "This change is no longer waiting for a decision.";
  if (!["approved", "rejected"].includes(i.outcome)) return "Decide approved or rejected.";
  if (i.deciderId === i.requestedById) return "You can't decide your own change request.";
  if (i.priorDeciders.includes(i.deciderId))
    return "You already decided an earlier step; a different person must decide this one.";
  const need = i.steps[i.currentStep - 1];
  if (!need) return "There is no step waiting.";
  if (i.deciderRole !== need && i.deciderRole !== "SUPER_ADMIN")
    return `This step needs a ${need.toLowerCase().replace(/_/g, " ")}.`;
  if (i.outcome === "rejected" && (i.note ?? "").trim().length < 10)
    return "Say why you are rejecting it (at least 10 characters).";
  return null;
}
export function afterDecision(
  steps: string[],
  currentStep: number,
  outcome: string,
): { status: "pending" | "approved" | "rejected"; currentStep: number } {
  if (outcome === "rejected") return { status: "rejected", currentStep };
  return currentStep >= steps.length
    ? { status: "approved", currentStep }
    : { status: "pending", currentStep: currentStep + 1 };
}
/** Whether an approval authorises THIS change: approved, unused, recent, for this subject, covering every changed field. */
export function approvalCovers(
  a: {
    subjectType: string;
    subjectId: string;
    status: string;
    appliedAt: Date | null;
    decidedAt: Date | null;
    proposal: Record<string, unknown>;
  },
  want: { subjectType: string; subjectId: string; fields: string[] },
  now: Date,
): string | null {
  if (a.subjectType !== want.subjectType || a.subjectId !== want.subjectId)
    return "That approval is for a different item.";
  if (a.status !== "approved") return "That change request has not been approved.";
  if (a.appliedAt) return "That approval has already been used.";
  if (a.decidedAt && now.getTime() - a.decidedAt.getTime() > APPROVAL_VALID_DAYS * DAY)
    return `That approval expired (it is valid for ${APPROVAL_VALID_DAYS} days).`;
  const uncovered = want.fields.filter((f) => !(f in a.proposal));
  if (uncovered.length) return `The approval does not cover: ${uncovered.join(", ")}.`;
  return null;
}
/** The fields of `patch` whose values really differ from the current ones (an unchanged value needs no approval). */
export function changedFields(
  current: Record<string, unknown>,
  patch: Record<string, unknown>,
): string[] {
  const same = (a: unknown, b: unknown) =>
    a instanceof Date || b instanceof Date
      ? new Date(a as never).getTime() === new Date(b as never).getTime()
      : JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  return Object.keys(patch).filter((k) => patch[k] !== undefined && !same(current[k], patch[k]));
}
