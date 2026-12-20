import type { CriterionState } from "../models";
export interface OverviewEvidenceRef {
  id: string;
  title: string;
  status: string;
}
export interface OverviewCriterion {
  id: string;
  code: string;
  text: string;
  required: boolean;
  status: CriterionState;
  evidence: OverviewEvidenceRef[];
}
export interface OverviewUnit {
  id: string;
  code: string;
  title: string;
  total: number;
  covered: number;
  waiting: number;
  missing: number;
  pct: number;
  criteria: OverviewCriterion[];
}
export interface Blocker {
  kind: "missing_evidence" | "declaration" | "returned_evidence" | "state" | "template_section";
  params: Record<string, any>;
}
export interface NoPortfolio {
  portfolio: null;
}
export interface PortfolioOverview {
  portfolio: {
    id: string;
    state: string;
    createdAt: string;
    targetDate: string | null;
    submittedAt: string | null;
    programme: string | null;
    assessor: string | null;
    trainer: string | null;
    official: boolean;
  };
  totals: { criteria: number; covered: number; waiting: number; missing: number; pct: number };
  counts: Record<string, number>;
  units: OverviewUnit[];
  readiness: { ready: boolean; blockers: Blocker[]; declarationSignedAt: string | null };
  next:
    | "add_evidence"
    | "fix_returned"
    | "sign_declaration"
    | "submit"
    | "wait_review"
    | "verified"
    | "review_status";
  canAddEvidence: boolean;
  canSubmit: boolean;
  history: Array<{ at: string; from: string; to: string; by: string | null }>;
  receipts: Array<{
    id: string;
    versionNo: number;
    takenAt: string;
    itemCount: number;
    contentSha256: string;
  }>;
  results: { total: number; outcomes: Record<string, number>; official: boolean };
  unreadFeedback: number;
  provisional: boolean;
}
export interface SearchResult {
  kind: "evidence" | "criterion" | "feedback";
  id: string;
  title: string;
  subtitle: string | null;
  route: string;
}
