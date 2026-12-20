/** Shapes returned by the staff dashboard routes (batch F4, stream C). */
export interface Delta {
  current: number;
  previous: number;
  change: number;
  changePct: number | null;
  direction: "up" | "down" | "flat";
}
export interface WeekRow {
  weekStart: string;
}

export interface AssessorDashboard {
  updatedAt: string;
  workload: {
    open: number;
    capacity: number;
    usedPct: number | null;
    overdue: number;
    dueSoon: number;
  };
  thisWeek: { decisions: Delta; feedback: Delta };
  perWeek: Array<WeekRow & { decisions: number; feedback: number }>;
  spark: { label: string; points: Array<{ x: string; y: number }> };
  ageing: { fresh: number; week: number; stale: number };
  turnaround: {
    medianDays: number | null;
    recentMedianDays: number | null;
    meanDays: number | null;
    completed: number;
    onTimePct: number | null;
  };
  outcomes: { competent: number; notYet: number; other: number; corrected: number; total: number };
  feedback: { given: number; acknowledged: number; awaiting: number; readPct: number | null };
  queue: Array<{
    portfolioId: string;
    learner: string;
    dueAt: string;
    daysLeft: number;
    assigned: string;
    escalation: number;
  }>;
  totals: { decisions: number; learners: number };
}
export interface AssessorDecisions {
  items: Array<{
    id: string;
    portfolioId: string;
    learner: string;
    criterion: { code: string; text: string } | null;
    outcome: string;
    status: string;
    revision: number;
    decidedAt: string;
    rationale: string | null;
  }>;
  total: number;
  next: number | null;
  counts: { all: number; competent: number; not_yet_competent: number };
  months: Array<{ month: string; count: number; notYet: number }>;
  rationaleMedianChars: number;
}
export interface LearnerRow {
  portfolioId: string;
  name: string;
  state: string;
  total: number;
  covered: number;
  waiting: number;
  coveredPct: number;
  idleDays: number | null;
  dueAt: string | null;
}
export interface AssessorLearners {
  learners: LearnerRow[];
  buckets: Array<{ label: string; value: number }>;
  totals: { learners: number; waiting: number; idle: number };
}

export interface VerifierDashboard {
  updatedAt: string;
  sample: null | {
    drawnOn: string;
    seed: string;
    selected: number;
    checked: number;
    standardPct: number;
    newAssessorPct: number;
  };
  findings: {
    total: number;
    open: number;
    critical: number;
    major: number;
    minor: number;
    perWeek: Array<WeekRow & { findings: number; verdicts: number }>;
    byCategory: Array<{ category: string; count: number }>;
  };
  verdicts: { total: number; approved: number; returned: number; approvedPct: number | null };
  actions: {
    open: number;
    overdue: number;
    closed: number;
    meanDaysToClose: number | null;
    oldestOverdueDays: number | null;
  };
  perAssessor: Array<{
    assessorId: string;
    population: number;
    selected: number;
    forcedHighRisk: number;
  }>;
}
export interface Consistency {
  groupNotYetPct: number;
  assessors: Array<{
    assessorId: string;
    name: string;
    decisions: number;
    notYetPct: number | null;
    deviation: number | null;
    correctedPct: number | null;
    rationalePct: number | null;
    findings: number;
    openFindings: number;
    portfolios: number;
    enoughToCompare: boolean;
  }>;
  note: { minDecisions: number; portfolios: number };
}

export interface TrainerDashboard {
  updatedAt: string;
  learners: number;
  coverage: { meanPct: number; covered: number; total: number };
  activity: {
    perDay: Array<{ day: string; count: number }>;
    last7: number;
    activeLearners7: number;
  };
  engagement: { active: number; quiet: number; idle: number };
  returned: { learners: number; items: number };
  distribution: Array<{ label: string; value: number }>;
  evidenceKinds: Array<{ kind: string; count: number }>;
  states: Array<{ state: string; count: number }>;
  needsNudge: Array<{
    portfolioId: string;
    name: string;
    idleDays: number | null;
    coveredPct: number;
  }>;
  topMovers: Array<{ portfolioId: string; name: string; added: number }>;
}
export interface TrainerCohort {
  learners: Array<{
    portfolioId: string;
    name: string;
    state: string;
    covered: number;
    total: number;
    waiting: number;
    coveredPct: number;
    idleDays: number | null;
    returned: number;
    evidence: number;
    dueAt: string | null;
    daysToDue: number | null;
  }>;
  totals: { learners: number; evidence: number; returned: number; dueSoon: number };
}
