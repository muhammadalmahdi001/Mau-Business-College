import type { NextStep } from "../models";

/** Shapes returned by the F4 learner read models (backend/bff/f4a). Wording is built on the client from `kind` and `params`. */

export interface Delta {
  current: number;
  previous: number;
  change: number;
  changePct: number | null;
  direction: "up" | "down" | "flat";
}

export interface SeriesPoint {
  x: string;
  y: number;
}

export type EventKind =
  | "evidence_added"
  | "evidence_returned"
  | "evidence_withdrawn"
  | "feedback_given"
  | "feedback_acknowledged"
  | "decision_recorded"
  | "portfolio_state"
  | "receipt_issued";

export interface LearnerEvent {
  id: string;
  at: string;
  day: string;
  kind: EventKind;
  params: Record<string, any>;
  route: string | null;
}

export interface Deadline {
  id: string;
  day: string;
  kind: "portfolio_due" | "task_due" | "review_due";
  params: Record<string, any>;
  daysLeft: number;
  overdue: boolean;
  route: string;
}

export interface BadgeModel {
  id: string;
  group: "start" | "habit" | "coverage" | "feedback" | "finish";
  rule: string;
  current: number;
  target: number;
  earned: boolean;
  earnedOn: string | null;
  params: Record<string, any>;
}

export interface GoalWeek {
  weekStart: string;
  count: number;
  target: number | null;
  hit: boolean | null;
  current: boolean;
}

export interface GoalsModel {
  goal: { perWeek: number; setAt: string } | null;
  suggested: number;
  bounds: { min: number; max: number };
  thisWeek: {
    weekStart: string;
    weekEnd: string;
    count: number;
    target: number | null;
    pct: number | null;
    remaining: number | null;
    daysLeft: number;
    onTrack: boolean | null;
  };
  history: GoalWeek[];
  streakWeeks: number;
  perDay: Record<string, number>;
}

export interface DashboardModel {
  asOf: string;
  name: string;
  firstName: string | null;
  portfolio: {
    id: string;
    state: string;
    targetDate: string | null;
    createdAt: string;
    inReview: boolean;
  };
  coverage: {
    pct: number;
    covered: number;
    total: number;
    delta: Delta;
    series: SeriesPoint[];
    waiting: number;
    missing: number;
    plannedPct: number | null;
  };
  momentum: {
    streak: { current: number; longest: number; lastActiveOn: string | null };
    addedLast7: number;
    addedPrev7: number;
    activeDays30: number;
    perDay: Record<string, number>;
    last14: SeriesPoint[];
  };
  mix: {
    byStatus: Record<"accepted" | "waiting" | "returned" | "draft", number>;
    byKind: Array<{ kind: "image" | "video" | "audio" | "document"; count: number }>;
    total: number;
  };
  radar: Array<{
    id: string;
    code: string;
    title: string;
    pct: number;
    waitingPct: number;
    total: number;
    covered: number;
    target: number | null;
  }>;
  deadlines: Deadline[];
  overdue: number;
  next: NextStep[];
  moreNext: number;
  readiness: {
    ready: boolean;
    blockers: Array<{ kind: string; params: Record<string, any> }>;
    declarationSignedAt: string | null;
  };
  returned: Array<{ id: string; title: string; reason: string | null }>;
  feedback: Array<{
    id: string;
    at: string;
    from: string | null;
    text: string;
    nextStep: string;
    about: string | null;
  }>;
  feedbackUnread: number;
  results: Array<{
    id: string;
    outcome: string;
    at: string;
    criterion: { code: string; text: string } | null;
  }>;
  achievements: { earned: number; total: number; nearest: BadgeModel[]; latest: BadgeModel[] };
  goal: { perWeek: number | null; thisWeek: GoalsModel["thisWeek"]; streakWeeks: number };
  people: { assessor: string | null; trainer: string | null };
  recent: LearnerEvent[];
  provisional: boolean;
}

export interface CalendarMark {
  id: string;
  day: string;
  kind:
    | "portfolio_due"
    | "task_due"
    | "review_due"
    | "evidence_added"
    | "feedback_given"
    | "decision_recorded"
    | "portfolio_state";
  type: "due" | "done";
  params: Record<string, any>;
  route: string | null;
  overdue?: boolean;
}

export interface CalendarModel {
  today: string;
  month: string;
  prevMonth: string;
  nextMonth: string;
  marks: CalendarMark[];
  counts: { due: number; done: number; overdue: number };
  upcoming: Array<{
    id: string;
    day: string;
    kind: Deadline["kind"];
    params: Record<string, any>;
    daysLeft: number;
    route: string;
  }>;
  busiestDay: { day: string; count: number } | null;
}

export type CriterionResult = "competent" | "not_yet_competent" | "not_assessed";

export interface ResultCriterion {
  id: string;
  code: string;
  text: string;
  required: boolean;
  evidenceState: "covered" | "waiting" | "missing";
  result: CriterionResult;
  decidedAt: string | null;
  decidedBy: string | null;
  rationale: string | null;
  revisions: number;
  corrected: boolean;
  history: Array<{
    id: string;
    revision: number;
    outcome: CriterionResult;
    status: string;
    at: string;
    by: string | null;
    rationale: string | null;
    supersedes: string | null;
  }>;
}

export interface ResultUnit {
  id: string;
  code: string;
  title: string;
  result: "competent" | "not_yet_competent" | "in_progress" | "not_assessed";
  counts: { total: number; competent: number; notYet: number; notAssessed: number };
  pctAssessed: number;
  criteria: ResultCriterion[];
}

export interface ResultsModel {
  portfolio: { id: string; state: string };
  official: boolean;
  provisional: boolean;
  totals: { criteria: number; competent: number; notYet: number; notAssessed: number };
  units: ResultUnit[];
  summary: {
    unitsTotal: number;
    unitsCompetent: number;
    overall: "competent" | "some_not_yet" | "in_progress" | "not_assessed";
    lastDecisionAt: string | null;
  };
  canAppeal: boolean;
}

export interface TimelineModel {
  items: LearnerEvent[];
  next: string | null;
  total: number;
  matching: number;
  counts: Record<EventKind, number>;
  first: string | null;
}

export interface SkillCriterion {
  id: string;
  code: string;
  text: string;
  required: boolean;
  status: "covered" | "waiting" | "missing";
  evidence: { total: number; accepted: number; waiting: number };
  kinds: Array<"image" | "video" | "audio" | "document">;
  single: boolean;
  thin: boolean;
  lastOn: string | null;
  daysSince: number | null;
  stale: boolean;
}

export interface SkillsModel {
  portfolio: { id: string; state: string };
  units: Array<{
    id: string;
    code: string;
    title: string;
    pct: number;
    waitingPct: number;
    counts: { total: number; covered: number; waiting: number; missing: number };
    criteria: SkillCriterion[];
  }>;
  strongest: { id: string; code: string; title: string; pct: number } | null;
  weakest: { id: string; code: string; title: string; pct: number } | null;
  recommended: Array<{
    criterionId: string;
    code: string;
    text: string;
    unitId: string;
    unitCode: string;
    required: boolean;
    reason: "missing" | "stale" | "thin";
    daysSince: number | null;
  }>;
  kindTotals: Array<{ kind: "image" | "video" | "audio" | "document"; count: number }>;
  stats: { criteria: number; thin: number; stale: number; singleKind: number };
  staleAfterDays: number;
  radar: Array<{ id: string; code: string; title: string; covered: number; waiting: number }>;
}

export interface AchievementsModel {
  earned: number;
  total: number;
  badges: BadgeModel[];
  groups: Array<{ id: BadgeModel["group"]; earned: number; total: number }>;
  nearest: BadgeModel[];
  latest: BadgeModel[];
}
