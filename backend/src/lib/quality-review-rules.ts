// A18 — quality-review workflow (QA001-006, 010, 015, 017-019, 023-026, 030; CMP034; DASH010).
// Pure: kinds, states, who may do what, and the dashboard/CSV maths. The database side is quality-review-service.ts.
//
// One workflow serves every kind of review so that history, evidence, sign-off and the dashboard behave the same way
// whether the subject is a course, a programme, an examination paper or a regulatory requirement.

export type SubjectType = "course" | "programme" | "assessment" | "requirement";

export type ReviewKind = {
  key: string;
  label: string;
  subjectType: SubjectType;
  codes: string[];
  /** Roles that may be named as the reviewer for this kind (in addition to SUPER_ADMIN). */
  reviewerRoles: string[];
  description: string;
};

export const REVIEW_KINDS: readonly ReviewKind[] = [
  {
    key: "course_quality",
    label: "Course quality review",
    subjectType: "course",
    codes: ["QA001"],
    reviewerRoles: ["QA_OFFICER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "DEPUTY_PRINCIPAL"],
    description: "Periodic review of how a course is designed, taught and supported.",
  },
  {
    key: "curriculum_approval",
    label: "Curriculum approval",
    subjectType: "programme",
    codes: ["QA002"],
    reviewerRoles: ["QA_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "REGISTRAR"],
    description: "Sign-off of a new or changed programme curriculum before it is delivered.",
  },
  {
    key: "outcome_coverage",
    label: "Learning-outcome coverage review",
    subjectType: "course",
    codes: ["QA003"],
    reviewerRoles: ["QA_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"],
    description: "Check that every learning outcome is taught and assessed.",
  },
  {
    key: "content_moderation",
    label: "Course-content moderation",
    subjectType: "course",
    codes: ["QA004"],
    reviewerRoles: ["TRAINER", "QA_OFFICER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"],
    description: "Moderation of lessons, readings and media before or after release.",
  },
  {
    key: "assessment_quality",
    label: "Assessment quality review",
    subjectType: "assessment",
    codes: ["QA005"],
    reviewerRoles: ["TRAINER", "QA_OFFICER", "EXAMINATION_OFFICER", "DEPARTMENT_HEAD"],
    description: "Fairness, coverage and marking-guide review of an assessment.",
  },
  {
    key: "exam_paper_moderation",
    label: "Examination-paper moderation",
    subjectType: "assessment",
    codes: ["QA006"],
    reviewerRoles: ["EXAMINATION_OFFICER", "QA_OFFICER", "DEPARTMENT_HEAD"],
    description: "Internal moderation of an examination paper before it is sat.",
  },
  {
    key: "competency_moderation",
    label: "Competency-assessment moderation",
    subjectType: "assessment",
    codes: ["QA010"],
    reviewerRoles: ["TRAINER", "QA_OFFICER", "EXAMINATION_OFFICER", "PROGRAMME_COORDINATOR"],
    description: "Moderation of competency-based and practical assessment decisions.",
  },
  {
    key: "course_evaluation",
    label: "Course-evaluation review",
    subjectType: "course",
    codes: ["QA015"],
    reviewerRoles: ["QA_OFFICER", "DEPARTMENT_HEAD", "DEPUTY_PRINCIPAL"],
    description: "Review of student evaluation results and the response to them.",
  },
  {
    key: "programme_review",
    label: "Programme review",
    subjectType: "programme",
    codes: ["CMP034"],
    reviewerRoles: ["QA_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL"],
    description: "Whole-programme review with findings, actions and sign-off.",
  },
  {
    key: "regulatory_mapping",
    label: "Regulatory mapping review",
    subjectType: "requirement",
    codes: ["QA024"],
    reviewerRoles: ["QA_OFFICER", "PRINCIPAL", "REGISTRAR"],
    description:
      "Check that a regulatory requirement is mapped to the right programmes and evidence.",
  },
] as const;

export const REVIEW_KIND_KEYS = REVIEW_KINDS.map((k) => k.key);
export const kindDef = (key: string) => REVIEW_KINDS.find((k) => k.key === key) ?? null;

export const STATUSES = [
  "requested",
  "in_review",
  "changes_requested",
  "approved",
  "rejected",
  "withdrawn",
] as const;
export type ReviewStatus = (typeof STATUSES)[number];
export const TERMINAL: readonly string[] = ["approved", "rejected", "withdrawn"];
export const isTerminal = (s: string) => TERMINAL.includes(s);

export type ReviewAction =
  | "start"
  | "request_changes"
  | "resubmit"
  | "approve"
  | "reject"
  | "withdraw"
  | "reopen";
export const ACTIONS: readonly ReviewAction[] = [
  "start",
  "request_changes",
  "resubmit",
  "approve",
  "reject",
  "withdraw",
  "reopen",
];
export const isReviewAction = (a: unknown): a is ReviewAction =>
  typeof a === "string" && (ACTIONS as readonly string[]).includes(a);

const TRANSITIONS: Record<ReviewAction, { from: readonly string[]; to: ReviewStatus }> = {
  start: { from: ["requested"], to: "in_review" },
  request_changes: { from: ["in_review"], to: "changes_requested" },
  resubmit: { from: ["changes_requested"], to: "in_review" },
  approve: { from: ["in_review"], to: "approved" },
  reject: { from: ["in_review"], to: "rejected" },
  withdraw: { from: ["requested", "in_review", "changes_requested"], to: "withdrawn" },
  reopen: { from: ["approved", "rejected"], to: "in_review" },
};

/** Roles that may request, assign, withdraw or reopen reviews. */
export const REVIEW_MANAGERS = [
  "QA_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "SUPER_ADMIN",
] as const;
/** Roles that may open a review request. */
export const REVIEW_REQUESTERS = [
  "QA_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "EXAMINATION_OFFICER",
  "REGISTRAR",
  "SUPER_ADMIN",
] as const;
/** Roles that may read the register and dashboard. */
export const REVIEW_VIEWERS = [
  "QA_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "EXAMINATION_OFFICER",
  "REGISTRAR",
  "AUDITOR",
  "REGULATORY_INSPECTOR",
  "SUPER_ADMIN",
] as const;

export const isManager = (role: string) => (REVIEW_MANAGERS as readonly string[]).includes(role);
export const mayRequest = (role: string) => (REVIEW_REQUESTERS as readonly string[]).includes(role);
export const mayView = (role: string) => (REVIEW_VIEWERS as readonly string[]).includes(role);

export type ReviewRef = { status: string; requestedById: string; assigneeId: string | null };
export type Who = { id: string; role: string };

export const NOTE_REQUIRED: readonly ReviewAction[] = [
  "request_changes",
  "approve",
  "reject",
  "reopen",
  "withdraw",
];
export const MIN_NOTE = 10;

/**
 * Why this person cannot take this action, or null when they can.
 * Sign-off (approve, reject) belongs to the named reviewer and never to the person who asked for the review;
 * the same person cannot ask for a review and pass it, even a super administrator.
 */
export function actionProblem(
  action: ReviewAction,
  review: ReviewRef,
  who: Who,
  input: { note?: string | null; openActions?: number } = {},
): string | null {
  const t = TRANSITIONS[action];
  if (!t.from.includes(review.status))
    return `A review that is ${review.status.replace("_", " ")} cannot be ${verb(action)}.`;
  const manager = isManager(who.role);
  const assignee = review.assigneeId === who.id;
  const requester = review.requestedById === who.id;
  switch (action) {
    case "start":
      if (!review.assigneeId) return "Name a reviewer before the review is started.";
      if (!assignee && !manager)
        return "Only the named reviewer or a quality manager can start this review.";
      break;
    case "request_changes":
    case "approve":
    case "reject":
      if (!assignee && !manager)
        return "Only the named reviewer or a quality manager can decide this review.";
      if (!review.assigneeId) return "Name a reviewer before the review is decided.";
      if (action !== "request_changes" && requester)
        return "You asked for this review, so someone else must sign it off.";
      break;
    case "resubmit":
      if (!requester && !manager && !assignee)
        return "Only the person who asked for the review or a quality manager can send it back for review.";
      break;
    case "withdraw":
      if (!requester && !manager)
        return "Only the person who asked for the review or a quality manager can withdraw it.";
      break;
    case "reopen":
      if (!manager) return "Only a quality manager can reopen a decided review.";
      break;
  }
  if (NOTE_REQUIRED.includes(action) && (input.note ?? "").trim().length < MIN_NOTE)
    return `Write a note of at least ${MIN_NOTE} characters explaining the ${action.replace("_", " ")}.`;
  if (action === "approve" && (input.openActions ?? 0) > 0)
    return `Close or verify the ${input.openActions} open corrective action${input.openActions === 1 ? "" : "s"} before approving.`;
  return null;
}

export const nextStatus = (action: ReviewAction): ReviewStatus => TRANSITIONS[action].to;
export const eventName = (action: ReviewAction): string =>
  ({
    start: "started",
    request_changes: "changes_requested",
    resubmit: "resubmitted",
    approve: "approved",
    reject: "rejected",
    withdraw: "withdrawn",
    reopen: "reopened",
  })[action];
function verb(a: ReviewAction) {
  return {
    start: "started",
    request_changes: "sent back for changes",
    resubmit: "resubmitted",
    approve: "approved",
    reject: "rejected",
    withdraw: "withdrawn",
    reopen: "reopened",
  }[a];
}

/** Roles that may be named as reviewer for a kind. A super administrator is always allowed. */
export function assigneeProblem(
  kindKey: string,
  assignee: { id: string; role: string; active?: boolean } | null,
  requestedById: string,
): string | null {
  const kind = kindDef(kindKey);
  if (!kind) return "Unknown review type.";
  if (!assignee) return "That person was not found.";
  if (assignee.active === false) return "That account is deactivated.";
  if (assignee.id === requestedById)
    return "Pick someone other than the person who asked for the review.";
  if (assignee.role !== "SUPER_ADMIN" && !kind.reviewerRoles.includes(assignee.role))
    return `${assignee.role.replace(/_/g, " ").toLowerCase()} cannot review this kind of work.`;
  return null;
}

export type Dated = {
  dueDate: Date | null;
  status: string;
  createdAt: Date;
  decidedAt: Date | null;
  assigneeId: string | null;
  kind: string;
};

export function isOverdue(r: { dueDate: Date | null; status: string }, now: Date): boolean {
  return !!r.dueDate && !isTerminal(r.status) && r.dueDate.getTime() < now.getTime();
}

export type Dashboard = {
  total: number;
  open: number;
  overdue: number;
  unassigned: number;
  byStatus: Record<string, number>;
  byKind: { key: string; label: string; open: number; decided: number }[];
  averageDaysToDecision: number | null;
  oldestOpenDays: number | null;
};

export function dashboard(rows: Dated[], now: Date): Dashboard {
  const byStatus: Record<string, number> = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  let overdue = 0,
    unassigned = 0,
    open = 0,
    oldest: number | null = null;
  const days: number[] = [];
  for (const r of rows) {
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    if (!isTerminal(r.status)) {
      open++;
      if (!r.assigneeId) unassigned++;
      if (isOverdue(r, now)) overdue++;
      const age = Math.floor((now.getTime() - r.createdAt.getTime()) / 86_400_000);
      if (oldest === null || age > oldest) oldest = age;
    } else if ((r.status === "approved" || r.status === "rejected") && r.decidedAt) {
      days.push(Math.max(0, (r.decidedAt.getTime() - r.createdAt.getTime()) / 86_400_000));
    }
  }
  return {
    total: rows.length,
    open,
    overdue,
    unassigned,
    byStatus,
    byKind: REVIEW_KINDS.map((k) => ({
      key: k.key,
      label: k.label,
      open: rows.filter((r) => r.kind === k.key && !isTerminal(r.status)).length,
      decided: rows.filter(
        (r) => r.kind === k.key && (r.status === "approved" || r.status === "rejected"),
      ).length,
    })),
    averageDaysToDecision: days.length
      ? Math.round((days.reduce((a, b) => a + b, 0) / days.length) * 10) / 10
      : null,
    oldestOpenDays: oldest,
  };
}

/** Evidence links must point somewhere a reviewer can open: https/http, or a path on this site. */
export function evidenceUrlProblem(url: string): string | null {
  const u = url.trim();
  if (!u) return "Give the evidence a link.";
  if (u.length > 2000) return "That link is too long.";
  if (u.startsWith("/") && !u.startsWith("//")) return null;
  try {
    const p = new URL(u);
    return p.protocol === "https:" || p.protocol === "http:"
      ? null
      : "Evidence links must start with https:// or be a path on this site.";
  } catch {
    return "That is not a valid link.";
  }
}

export const MAX_EVIDENCE_PER_REVIEW = 50;

export function parseDue(
  input: unknown,
  now: Date,
): { ok: true; value: Date | null } | { ok: false; message: string } {
  if (input === undefined || input === null || input === "") return { ok: true, value: null };
  const d = new Date(String(input));
  if (Number.isNaN(d.getTime()))
    return { ok: false, message: "That due date is not a valid date." };
  if (d.getTime() < now.getTime() - 86_400_000)
    return { ok: false, message: "The due date is in the past." };
  return { ok: true, value: d };
}

// ---- CSV (QA025) ----------------------------------------------------------------------------------------------
export type CsvCell = string | number | boolean | null;
export type ExportReview = {
  id: string;
  kind: string;
  subjectLabel: string;
  title: string;
  status: string;
  requestedBy: string;
  assignee: string;
  dueDate: Date | null;
  createdAt: Date;
  decidedAt: Date | null;
  decisionNote: string | null;
  evidenceCount: number;
  openActions: number;
  closedActions: number;
};
export const REVIEW_CSV_HEAD = [
  "Review id",
  "Type",
  "Subject",
  "Title",
  "Status",
  "Requested by",
  "Reviewer",
  "Due",
  "Opened",
  "Decided",
  "Decision note",
  "Evidence items",
  "Open actions",
  "Closed actions",
];
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
export function reviewCsvRows(rows: ExportReview[]): CsvCell[][] {
  return rows.map((r) => [
    r.id,
    kindDef(r.kind)?.label ?? r.kind,
    r.subjectLabel,
    r.title,
    r.status.replace("_", " "),
    r.requestedBy,
    r.assignee,
    day(r.dueDate),
    day(r.createdAt),
    day(r.decidedAt),
    r.decisionNote ?? "",
    r.evidenceCount,
    r.openActions,
    r.closedActions,
  ]);
}
export const EVENT_CSV_HEAD = ["Review id", "When", "Who", "Action", "From", "To", "Note"];
export type ExportEvent = {
  reviewId: string;
  createdAt: Date;
  actor: string;
  action: string;
  fromStatus: string | null;
  toStatus: string | null;
  note: string | null;
};
export function eventCsvRows(rows: ExportEvent[]): CsvCell[][] {
  return rows.map((e) => [
    e.reviewId,
    e.createdAt.toISOString(),
    e.actor,
    e.action.replace("_", " "),
    e.fromStatus ?? "",
    e.toStatus ?? "",
    e.note ?? "",
  ]);
}

/** Corrective-action status helpers shared with the compliance routes. */
export const ACTION_OPEN = ["open", "in_progress"] as const;
export const ACTION_STATUSES = ["open", "in_progress", "verified", "closed"] as const;
const ACTION_NEXT: Record<string, readonly string[]> = {
  open: ["in_progress", "closed"],
  in_progress: ["verified", "closed", "open"],
  verified: ["closed", "in_progress"],
  closed: [],
};
export function actionStatusProblem(from: string, to: string): string | null {
  if (from === to) return `The action is already ${from.replace("_", " ")}.`;
  if (!(ACTION_NEXT[from] ?? []).includes(to))
    return from === "closed"
      ? "A closed action cannot be changed. Raise a new action instead."
      : `An action that is ${from.replace("_", " ")} cannot move to ${to.replace("_", " ")}.`;
  return null;
}
