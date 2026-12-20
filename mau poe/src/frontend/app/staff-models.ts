/** Shapes of the staff read models (assessor, coordinator, administrator). Mirrors src/backend/bff/{review,coordinator,admin}.ts. */

export type QueueStatus = "waiting" | "overdue" | "resubmitted" | "decided";
export interface QueueRow {
  reviewId: string;
  portfolioId: string;
  learner: { id: string; name: string };
  unit: { code: string | null; title: string } | null;
  evidenceCount: number;
  waitingCount: number;
  status: QueueStatus;
  overdueDays: number;
  dueAt: string | null;
  assessor: { id: string; name: string | null };
  decidedAt?: string;
}
export interface QueueModel {
  scope: "all" | "mine";
  counts: { waiting: number; overdue: number; resubmitted: number; decided: number };
  capacity: { open: number; capacity: number } | null;
  units: Array<{ id: string; title: string }>;
  rows: QueueRow[];
  canHandOver: boolean;
}

export interface Candidate {
  id: string;
  name: string;
  open: number;
  capacity: number;
  eligible: boolean;
  reason: string | null;
}

export interface ReviewCriterion {
  id: string;
  code: string;
  text: string;
  mandatory: boolean;
  state: "covered" | "waiting" | "missing";
  evidenceIds: string[];
  acceptedIds: string[];
  decision: {
    id: string;
    outcome: string;
    rationale: string | null;
    decidedAt: string;
    decidedBy: string | null;
    revision: number;
  } | null;
}
export interface ReviewEvidence {
  id: string;
  title: string;
  kind: "image" | "video" | "audio" | "document";
  mime: string;
  status: string;
  collectedAt: string;
  submittedAt: string | null;
  version: number;
  altText: string | null;
  contribution: string | null;
  scan: string | null;
  criteria: Array<{ id: string; code: string; text: string; unitId: string }>;
  file: string | null;
  canAct: boolean;
}
export interface ReviewModel {
  portfolio: {
    id: string;
    state: string;
    submittedAt: string | null;
    dueAt: string | null;
    reviewId: string | null;
    learner: { id: string; name: string; registrationNo: string | null };
    assessor: { id: string | null; name: string | null };
    trainer: string | null;
  };
  canDecide: boolean;
  canReturn: boolean;
  outcomes: Array<{ value: string; label: string; competent: boolean }>;
  returnReasons: string[];
  rejectReasons: string[];
  summary: { criteria: number; decided: number; accepted: number; waitingEvidence: number };
  units: Array<{ id: string; code: string | null; title: string; criteria: ReviewCriterion[] }>;
  evidence: ReviewEvidence[];
  feedback: Array<{
    id: string;
    evidenceId: string | null;
    text: string;
    nextStep: string;
    givenAt: string;
    from: string | null;
    acknowledged: boolean;
    reply: string | null;
  }>;
  decisions: Array<{
    id: string;
    criterionId: string | null;
    unitId: string | null;
    outcome: string;
    rationale: string | null;
    decidedAt: string;
    decidedBy: string | null;
    revision: number;
    status: string;
  }>;
}

export interface OverviewModel {
  programmes: Array<{ id: string; name: string; cohort: string | null }>;
  counts: { learners: number; assessors: number };
  updatedAt: string;
  kpis: {
    criteriaCovered: { percent: number; total: number; covered: number };
    waitingForReview: { count: number; oldestDays: number };
    atRisk: { count: number };
    decidedThisWeek: { count: number; lastWeek: number };
  };
  units: Array<{
    id: string;
    code: string | null;
    title: string;
    coveredPercent: number;
    waitingPercent: number;
  }>;
  attention: Array<{
    learnerId: string;
    portfolioId: string;
    name: string;
    kind: "overdue" | "inactive" | "behind";
    params: Record<string, any>;
  }>;
  assessors: Array<{ id: string; name: string; open: number; capacity: number }>;
}
export interface LearnersModel {
  counts: { all: number; review: number; overdue: number; inactive: number };
  rows: Array<{
    portfolioId: string;
    learner: { id: string; name: string; registrationNo: string | null };
    state: string;
    coveredPercent: number;
    covered: number;
    total: number;
    waiting: number;
    idleDays: number | null;
    assessor: { id: string | null; name: string | null };
    overdueDays: number;
    trainer: string | null;
  }>;
}
export interface AssessorsModel {
  rows: Array<{
    id: string;
    name: string;
    email: string | null;
    active: boolean;
    capacity: number;
    open: number;
    overdue: number;
    decidedThisWeek: number;
    portfolios: Array<{ portfolioId: string; learner: string; dueAt: string }>;
  }>;
}

export type UserStatus = "active" | "suspended" | "invited" | "no_login";
export interface UserRow {
  id: string;
  name: string;
  email: string | null;
  username: string | null;
  role: string | null;
  persona: string | null;
  programmes: Array<{ id: string; name: string }>;
  status: UserStatus;
  canSignIn: boolean;
  isYou: boolean;
}
export interface UsersModel {
  counts: { all: number; assessors: number; learners: number; invites: number };
  programmes: Array<{ id: string; name: string }>;
  roleChoices: Array<{ value: string; persona: string }>;
  rows: UserRow[];
}
export interface AuditModel {
  total: number;
  rows: Array<{
    seq: number;
    at: string;
    actor: string | null;
    action: string;
    entity: string | null;
    entityId: string | null;
  }>;
}
export interface HealthModel {
  status: string;
  checkedAt: string | null;
  probes: Array<{ name: string; ok: boolean; detail?: string }>;
  queue: { pending: number; failed: number; sent: number };
  lastBackup: { at: string | null; status: string | null } | null;
  totals: { users: number; portfolios: number; openReviews: number };
}

/* Verifier, corrective actions and trainer (batch F3). Mirrors src/backend/bff/{verify,trainer}.ts. */
export type VerifyState = "to_verify" | "verified" | "returned";
export interface VerifyRow {
  portfolioId: string;
  learner: { id: string; name: string };
  assessor: { id: string; name: string | null };
  decisions: number;
  competent: number;
  risk: "low" | "medium" | "high";
  state: VerifyState;
  openFindings: number;
  lastDecisionAt: string | null;
}
export interface VerifyOverview {
  plan: {
    id: string;
    at: string;
    seed: string;
    standardPct: number;
    newAssessorPct: number;
    minPerAssessor: number;
    algorithm: string;
    population: number;
    selected: number;
  } | null;
  populationCount: number;
  counts: { to_verify: number; verified: number; returned: number; all: number };
  rows: VerifyRow[];
  kpis: {
    toVerify: number;
    verified: number;
    returned: number;
    openFindings: number;
    actionsOpen: number;
    actionsOverdue: number;
  };
  assessors: Array<{
    id: string;
    name: string | null;
    decisions: number;
    competent: number;
    population: number;
    sampled: number;
    findings: number;
    corrected: number;
    competentPercent: number;
  }>;
  defaults: { standardPct: number; newAssessorPct: number; minPerAssessor: number };
}
export interface VerifyFinding {
  id: string;
  subjectKind: string;
  subjectId: string;
  category: string;
  severity: "minor" | "major" | "critical";
  description: string;
  at: string;
  by: string | null;
  status: "open" | "closed";
}
export interface ActionRow {
  id: string;
  title: string;
  severity: "minor" | "major" | "critical";
  state: "open" | "overdue" | "done" | "closed";
  dueAt: string;
  raisedAt: string;
  owner: { id: string; name: string | null };
  raisedBy: string | null;
  portfolioId: string | null;
  learner: string | null;
  finding: { id: string; category: string; description: string } | null;
  doneNote: string | null;
  closeNote: string | null;
  daysOverdue: number;
}
export interface VerifyPortfolioModel extends ReviewModel {
  verification: {
    state: VerifyState;
    independent: boolean;
    canDecide: boolean;
    categories: string[];
    severities: string[];
    slaDays: Record<string, number>;
    openFindings: number;
    criticalOpen: number;
    findings: VerifyFinding[];
    actions: ActionRow[];
    history: Array<{
      id: string;
      outcome: "approve" | "return";
      reason: string | null;
      at: string;
      by: string | null;
    }>;
    staff: Array<{ id: string; name: string; role: string }>;
  };
}
export interface ActionsModel {
  view: "verifier" | "owner";
  counts: { open: number; overdue: number; done: number; closed: number; all: number };
  completionPercent: number;
  rows: ActionRow[];
}
export interface RecurringModel {
  rows: Array<{
    assessorId: string;
    name: string | null;
    category: string;
    count: number;
    programmes: string[];
  }>;
}

export interface TrainerOverview {
  programme: { name: string; cohort: string | null } | null;
  updatedAt: string;
  counts: { learners: number };
  kpis: {
    coveredPercent: number;
    covered: number;
    total: number;
    waitingForReview: number;
    needsHelp: number;
    actionsOpen: number;
    actionsOverdue: number;
  };
  units: Array<{
    id: string;
    code: string | null;
    title: string;
    coveredPercent: number;
    waitingPercent: number;
  }>;
  attention: Array<{
    portfolioId: string;
    learnerId: string;
    name: string;
    kind: "returned" | "inactive" | "behind";
    params: Record<string, any>;
  }>;
  stages: { active: number; review: number; returned: number; verified: number };
}
export interface TrainerLearnersModel {
  counts: { all: number; needs: number; returned: number; inactive: number };
  rows: Array<{
    portfolioId: string;
    learner: { id: string; name: string; registrationNo: string | null };
    state: string;
    coveredPercent: number;
    covered: number;
    total: number;
    waiting: number;
    returned: number;
    idleDays: number | null;
    needs: Array<"returned" | "inactive" | "behind">;
    lastReminderAt: string | null;
  }>;
}
export interface TrainerLearnerModel {
  portfolio: ReviewModel["portfolio"];
  summary: ReviewModel["summary"];
  units: Array<{
    id: string;
    code: string | null;
    title: string;
    criteria: Array<{ id: string; code: string; text: string; state: string }>;
  }>;
  evidence: Array<{
    id: string;
    title: string;
    kind: string;
    status: string;
    collectedAt: string;
    criteria: string[];
  }>;
  feedback: ReviewModel["feedback"];
}
