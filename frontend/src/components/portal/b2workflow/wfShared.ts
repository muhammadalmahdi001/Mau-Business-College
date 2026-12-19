// B2 workflow desk — shared types and small helpers (no network calls here).
export const ROLE_OPTIONS: { id: string; label: string }[] = [
  { id: "DEPARTMENT_HEAD", label: "Head of department" },
  { id: "PROGRAMME_COORDINATOR", label: "Programme coordinator" },
  { id: "REGISTRAR", label: "Registrar" },
  { id: "ADMISSIONS_OFFICER", label: "Admissions officer" },
  { id: "EXAMINATION_OFFICER", label: "Examination officer" },
  { id: "QA_OFFICER", label: "Quality assurance officer" },
  { id: "HR_OFFICER", label: "HR officer" },
  { id: "FINANCE_OFFICER", label: "Finance officer" },
  { id: "ACCOUNTANT", label: "Accountant" },
  { id: "LIBRARIAN", label: "Librarian" },
  { id: "ICT_ADMIN", label: "ICT administrator" },
  { id: "DEPUTY_PRINCIPAL", label: "Deputy Principal" },
  { id: "PRINCIPAL", label: "Principal" },
  { id: "BOARD_MEMBER", label: "Board member" },
  { id: "SUPER_ADMIN", label: "Super admin" },
];

export const roleName = (id?: string | null) =>
  ROLE_OPTIONS.find((r) => r.id === id)?.label ??
  (id
    ? id
        .replace(/_/g, " ")
        .toLowerCase()
        .replace(/^./, (c) => c.toUpperCase())
    : "—");

export type EvidenceReq = { label: string; required: boolean };

export type CaseStage = {
  order: number;
  name: string;
  approverRole: string;
  minAmount: number | null;
  maxAmount: number | null;
  dueInHours: number | null;
  escalateToRole: string | null;
  requiredEvidence: EvidenceReq[];
  namedApprovers: string[];
  state: "current" | "approved" | "waiting";
};

export type CaseData = {
  summary: {
    id: string;
    title: string;
    status: string;
    workflow: string;
    version: number;
    amount: number | null;
    startedByName: string;
    startedAt: string;
    completedAt: string | null;
    currentStageOrder: number;
    currentStageName: string | null;
    dueAt: string | null;
    escalationLevel: number;
    resubmitCount: number;
    cancelReason: string | null;
    reverseReason: string | null;
  };
  dueText: string;
  stages: CaseStage[];
  history: {
    id: string;
    seq: number;
    stageOrder: number;
    action: string;
    comment: string | null;
    actedAt: string;
    actedByName: string;
    onBehalfOfName: string | null;
    sealed: boolean;
  }[];
  evidence: {
    id: string;
    stageOrder: number;
    label: string;
    fileName: string | null;
    assetId: string | null;
    url: string | null;
    note: string | null;
    addedByName: string;
    addedAt: string;
    live: boolean;
  }[];
  checklist: {
    stageOrder: number;
    items: { label: string; required: boolean; provided: boolean }[];
    missing: string[];
  };
  escalations: { id: string; level: number; toRole: string; reason: string; at: string }[];
  compensations: {
    id: string;
    kind: string;
    status: string;
    at: string;
    requestedByName: string;
  }[];
  integrity: {
    ok: boolean;
    total: number;
    sealed: number;
    legacy: number;
    reason?: string;
    brokenAtSeq?: number;
  };
  you: {
    canDecide: boolean;
    cannotDecideBecause: string | null;
    actingForDelegator: boolean;
    canCancel: boolean;
    canReverse: boolean;
    canResubmit: boolean;
  };
};

export const ACTION_TEXT: Record<string, string> = {
  start: "Request started",
  approve: "Approved",
  reject: "Sent back / rejected",
  comment: "Note added",
  resubmit: "Resubmitted",
  cancel: "Cancelled",
  reverse: "Approval reversed",
};

export const STATUS_TEXT: Record<string, string> = {
  in_progress: "Waiting for approval",
  returned: "Sent back to requester",
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Cancelled",
  reversed: "Approval reversed",
};

export const statusTone = (s: string): "ok" | "warn" | "danger" | "neutral" =>
  s === "approved"
    ? "ok"
    : s === "rejected" || s === "reversed" || s === "cancelled"
      ? "danger"
      : s === "returned"
        ? "warn"
        : "neutral";

export function bandText(min: number | null, max: number | null, unit = "KES"): string {
  const f = (n: number) => `${unit} ${n.toLocaleString()}`;
  if (min === null && max === null) return "Any amount";
  if (min !== null && max === null) return `${f(min)} and above`;
  if (min === null && max !== null) return `Up to ${f(max)}`;
  return `${f(min as number)} to ${f(max as number)}`;
}

export const numOrNullText = (s: string): number | null => {
  const t = s.replace(/[^0-9.]/g, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
