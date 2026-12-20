export type CriterionState = "covered" | "waiting" | "missing";
export interface CriterionRef {
  id: string;
  code: string;
  text: string;
  unitId?: string;
}
export interface UnitSummary {
  id: string;
  code: string;
  title: string;
  total: number;
  covered: number;
  waiting: number;
  missing: number;
  pct: number;
}
export interface NextStep {
  id: string;
  kind: "fix_evidence" | "read_feedback" | "add_evidence" | "sign_declaration" | "submit";
  params: Record<string, any>;
  route: string;
}
export interface ActivityItem {
  at: string;
  kind: string;
  params: Record<string, any>;
}
export interface HomeModel {
  asOf: string;
  name: string;
  firstName: string | null;
  portfolio: { id: string; state: string; targetDate: string | null };
  headline: {
    totalCriteria: number;
    coveredCriteria: number;
    overallPct: number;
    focusUnit: { id: string; code: string; title: string; pct: number; missing: number } | null;
    ready: boolean;
  };
  units: UnitSummary[];
  next: NextStep[];
  moreNext: number;
  returned: Array<{ id: string; title: string; reason: string | null }>;
  feedbackUnread: number;
  activity: ActivityItem[];
  provisional: boolean;
}
export interface EvidenceView {
  id: string;
  title: string;
  kind: "image" | "video" | "audio" | "document";
  mime: string;
  sizeBytes: number;
  status: string;
  collectedAt: string;
  submittedAt: string | null;
  altText: string | null;
  simulated: boolean;
  source: string;
  criteria: CriterionRef[];
  returnReason: string | null;
  canWithdraw: boolean;
  canFix: boolean;
  thumb?: string | null;
  contribution: string | null;
  file: string | null;
  qualityWarning: string | null;
}
export interface PortfolioModel {
  portfolio: { id: string; state: string };
  counts: Record<string, number>;
  items: EvidenceView[];
  units: Array<{ id: string; code: string; title: string }>;
  coverageByCriterion: Record<string, CriterionState>;
}
export interface EvidenceDetail extends EvidenceView {
  history: Array<{
    id: string;
    from: string | null;
    at: string;
    text: string;
    nextStep: string | null;
    acknowledged: boolean;
    reply: string | null;
  }>;
  canTag?: boolean;
  replacedBy: string | null;
  reflection: { text: string | null } | null;
}
export interface ProgressModel {
  portfolio: { id: string; state: string; targetDate: string | null };
  totals: { criteria: number; covered: number; waiting: number; missing: number; pct: number };
  units: Array<
    UnitSummary & {
      criteria: Array<{
        id: string;
        code: string;
        text: string;
        required: boolean;
        status: CriterionState;
      }>;
    }
  >;
  outstandingTasks: Array<{
    id: string;
    title: string;
    unitId: string;
    dueOn: string | null;
    overdue: boolean;
    status: string;
  }>;
  trend: {
    status: string;
    currentPct: number;
    criteriaBehind: number;
    projectedFullCoverage: string | null;
    weeks: Array<{ week: number; weekStart: string; actual: number; expected: number }>;
  } | null;
  provisional: boolean;
}
export interface FeedbackItem {
  id: string;
  from: string | null;
  at: string;
  text: string;
  nextStep: string | null;
  evidence: { id: string; title: string } | null;
  criterion: CriterionRef | null;
  acknowledged: boolean;
  reply: string | null;
  acknowledgedAt: string | null;
}
export interface DecisionItem {
  id: string;
  outcome: string;
  decidedAt: string;
  by: string | null;
  rationale: string | null;
  criterion: CriterionRef | null;
  unit: { id: string; code: string; title: string } | null;
  official: boolean;
}
export interface FeedbackModel {
  portfolio: { id: string; state: string };
  feedback: FeedbackItem[];
  returned: EvidenceView[];
  decisions: DecisionItem[];
  unread: number;
  provisional: boolean;
}
export interface PickerModel {
  portfolioId: string;
  units: Array<{
    id: string;
    code: string;
    title: string;
    criteria: Array<{
      id: string;
      code: string;
      text: string;
      required: boolean;
      status: CriterionState;
    }>;
  }>;
}
export interface Blocker {
  kind: "missing_evidence" | "declaration" | "returned_evidence" | "state" | "template_section";
  params: Record<string, any>;
}
export interface ChecklistModel {
  portfolioId: string;
  ready: boolean;
  blockers: Blocker[];
  declarationSignedAt: string | null;
  state: string;
  units: UnitSummary[];
  evidenceCount: number;
}
export interface Receipt {
  id: string;
  versionNo: number;
  takenAt: string;
  itemCount: number;
  contentSha256: string;
}
export interface ProfileModel {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  registrationNo: string | null;
  programme: { id: string; name: string | null } | null;
  portfolio: { id: string; state: string; createdAt: string; targetDate: string | null } | null;
  assessor: string | null;
  trainer: string | null;
  roles: string[];
}
