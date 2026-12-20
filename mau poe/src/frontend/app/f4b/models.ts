/** Shapes returned by the workplace, RPL, appeals and supervision routes (batch F4, stream B). */

export interface TaskStatusRow {
  code: string;
  counted: number;
  needed: number;
  status: "complete" | "partial" | "not_done" | "done_unconfirmed";
}
export interface WeekHours {
  weekStart: string;
  hours: number;
  entries: number;
}

export interface WorkplaceOverview {
  placement: null | {
    employer: string;
    supervisorName: string;
    start: string;
    end: string;
    phase: "planned" | "active" | "ended";
    dayNumber: number;
    totalDays: number;
    daysLeft: number;
  };
  hours?: {
    required: number;
    logged: number;
    signed: number;
    pctSigned: number;
    pctLogged: number;
    signedSharePct: number;
  };
  weeks?: WeekHours[];
  unsigned?: { count: number; oldest: string | null; overdue: number };
  tasks?: TaskStatusRow[];
  taskPct?: number;
  completion?: {
    completable: boolean;
    blockers: string[];
    missingTaskTypes: string[];
    attendancePct: number;
    visits: { done: number; needed: number };
    finalReport: boolean;
    reflection: boolean;
  };
  problems?: string[];
  taskTypes: string[];
}

export interface LogEntry {
  id: string;
  date: string;
  hours: number;
  taskCodes: string[];
  note: string;
  signedOn: string | null;
  disputed: string | null;
}
export interface LogbookModel {
  placement: null | { start: string; end: string; maxHoursPerDay: number };
  counts: { all: number; unsigned: number; signed: number; disputed: number };
  entries: LogEntry[];
  total: number;
  weeks: WeekHours[];
  totalHours: number;
  signedSharePct: number;
  unsignedOlderThanLimit: string[];
  problems: string[];
  taskTypes: string[];
}

export interface TasksModel {
  placement: null | { employer: string };
  perTask: Array<{
    code: string;
    counted: number;
    needed: number;
    status: TaskStatusRow["status"];
    waiting: number;
  }>;
  done: Array<{
    id: string;
    code: string;
    completedOn: string;
    confirmedOn: string | null;
    evidenceCount: number;
  }>;
  completePct: number;
  unrecognised: string[];
}

export interface CompletionModel {
  placement: null | { employer: string; end: string };
  completable: boolean;
  steps: Array<{
    id: "hours" | "tasks" | "final_report" | "reflection" | "visits";
    done: boolean;
    have: number;
    need: number;
  }>;
  doneCount: number;
  total: number;
  blockers: string[];
  attendancePct: number;
  hoursAchieved: number;
  signedHours: number;
  extra: number;
}

export interface RplModel {
  claim: null | {
    id: string;
    status: string;
    stageIndex: number;
    createdAt: string;
    units: Array<{ id: string; code: string; title: string }>;
    log: Array<{ at: string; by: string; to: string }>;
  };
  eligibility?: { eligible: boolean; reasons: string[]; months: number; needed: number };
  experiences?: Array<{
    id: string;
    employer: string;
    role: string;
    from: string;
    to?: string;
    refereeName: string;
    refereeContact: string;
    refereeConfirmed: boolean;
  }>;
  evidence?: Array<{ id: string; title: string; status: string; criterionIds: string[] }>;
  gaps?: Array<{ criterionId: string; code: string; gapType: "no_evidence" | "unverified_only" }>;
  suggested?: Array<{ criterionId: string; suggested: string }>;
  criteriaTotal?: number;
  criteriaCovered?: number;
  units: Array<{ id: string; code: string; title: string }>;
  minMonths: number;
  stages: string[];
}

export interface AppealRow {
  id: string;
  status: "filed" | "acknowledged" | "under_review" | "upheld" | "not_upheld" | "withdrawn";
  open: boolean;
  filedAt: string;
  deadline: string;
  grounds: Array<{ code: string; statement: string }>;
  criterion: { code: string | null; text: string | null };
  original: null | { outcome: string; decidedAt: string; rationale: string | null };
  events: Array<{ at: string; kind: string; by: string; note?: string }>;
  outcomeNote: string | null;
  decidedAt: string | null;
  daysOpen: number;
}
export interface AppealsModel {
  items: AppealRow[];
  openCount: number;
  total: number;
}
export interface AppealableModel {
  items: Array<{
    decisionId: string;
    code: string | null;
    text: string | null;
    outcome: string;
    decidedAt: string;
    rationale: string | null;
    eligible: boolean;
    reasons: string[];
    deadline: string;
    daysLeft: number;
  }>;
  windowDays: number;
  grounds: string[];
}
export interface AppealQueueModel {
  items: Array<{
    id: string;
    status: AppealRow["status"];
    filedAt: string;
    daysOpen: number;
    originalAssessorId: string | null;
    reviewerId: string | null;
    grounds: string[];
    conflicted: boolean;
  }>;
  open: number;
  decided: number;
}

export interface SupervisionOverview {
  learners: Array<{
    learnerId: string;
    name: string;
    employer: string;
    end: string;
    daysLeft: number;
    hours: { signed: number; required: number; pct: number };
    unsignedLogs: number;
    oldestUnsigned: string | null;
    overdueSigns: number;
    waitingTasks: number;
    finalReport: boolean;
    blockers: number;
    completable: boolean;
  }>;
  totals: {
    learners: number;
    unsignedLogs: number;
    overdueSigns: number;
    waitingTasks: number;
    readyToComplete: number;
  };
}
export interface SupervisionLearner {
  name: string;
  placement: { employer: string; start: string; end: string; requiredHours: number };
  logs: LogEntry[];
  tasks: Array<{
    id: string;
    code: string;
    completedOn: string;
    confirmedOn: string | null;
    evidenceCount: number;
  }>;
  completion: { blockers: string[]; signedHours: number; completable: boolean };
  weeks: WeekHours[];
}
