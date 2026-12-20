/** Shapes the F8 endpoints return. Kept in one place so the screens and their tests agree with the server. */
export type SettingKind =
  | "portfolio_template"
  | "sampling_rule"
  | "export_template"
  | "evidence_checklist"
  | "accommodations";
export type SettingStatus =
  | "draft"
  | "submitted"
  | "approved"
  | "active"
  | "superseded"
  | "rejected"
  | "withdrawn";
export const KIND_ORDER: SettingKind[] = [
  "portfolio_template",
  "sampling_rule",
  "evidence_checklist",
  "accommodations",
  "export_template",
];

export interface VersionBrief {
  id: string;
  version: number;
  status: SettingStatus;
  title: string;
  summary: string;
  author: string;
  effectiveFrom: string | null;
  updatedAt: string;
  valid: boolean | null;
  changeNote?: string;
  decidedBy?: string | null;
  decisionNote?: string | null;
  restoredFrom?: string | null;
}
export interface SettingRow {
  id: string;
  kind: SettingKind;
  scope: string;
  name: string;
  label: string;
  archived: boolean;
  active: VersionBrief | null;
  open: VersionBrief | null;
  updatedAt: string;
  latestVersion: number;
}
export interface KindInfo {
  kind: SettingKind;
  label: string;
  description: string;
  scopeLabel: string;
  read: boolean;
  edit: boolean;
  approve: boolean;
}
export interface Overview {
  kinds: KindInfo[];
  settings: SettingRow[];
  canSeeAny: boolean;
}

export interface Caps {
  read: boolean;
  edit: boolean;
  approve: boolean;
  canEdit?: boolean;
  canSubmit?: boolean;
  canApprove?: boolean;
  canWithdraw?: boolean;
  readOnly?: boolean;
  selfApprovalBlocked?: boolean;
}
export interface SettingEvent {
  at: string;
  by: string;
  event: string;
  note?: string;
}
export interface Validation {
  valid: boolean;
  problems: string[];
  checkedAt: string;
  service: string;
}
export interface Change {
  path: string;
  before: unknown;
  after: unknown;
  type: "added" | "removed" | "changed";
}
export interface VersionDetail {
  version: {
    id: string;
    settingId: string;
    kind: SettingKind;
    version: number;
    status: SettingStatus;
    title: string;
    changeNote: string;
    content: Record<string, any>;
    author: string;
    editors: string[];
    createdAt: string;
    updatedAt: string;
    effectiveFrom?: string;
    validation?: Validation;
    events: SettingEvent[];
    decisionNote?: string;
    restoredFrom?: string;
  };
  rev: number;
  summary: string;
  changes: Change[];
  comparedTo: string | null;
  capabilities: Caps;
}
export interface SettingDetail {
  setting: {
    id: string;
    kind: SettingKind;
    scope: string;
    name: string;
    archived: boolean;
    activeVersion: number | null;
    latestVersion: number;
  };
  label: string;
  scopeLabel: string;
  versions: VersionBrief[];
  capabilities: Caps;
}

export interface AccOption {
  key: string;
  label: string;
  kind: string;
  maxExtraTimePct: number | null;
  defaultExtraTimePct: number | null;
  taken: boolean;
}
export interface AccRequest {
  id: string;
  portfolioId: string;
  learnerId: string;
  learnerName?: string;
  optionKey: string;
  optionLabel: string;
  kind: string;
  reason: string;
  requestedExtraTimePct?: number;
  status: "pending" | "approved" | "declined" | "cancelled";
  requestedAt: string;
  decidedAt?: string;
  decisionNote?: string;
  grantId?: string;
}
export interface AccMine {
  portfolioId: string;
  configured: boolean;
  options: AccOption[];
  requests: AccRequest[];
  grants: Array<{
    id: string;
    optionKey: string;
    kind: string;
    extraTimePct?: number;
    approvedAt: string;
  }>;
  due: {
    dueAt: string | null;
    originalDueAt: string | null;
    extraDays: number;
    extraTimePct: number;
  };
}

export interface ChecklistItem {
  id: string;
  dimension: string;
  text: string;
  mandatory: boolean;
  weight: number;
}
export interface QualityScore {
  scorePct: number;
  passed: boolean;
  failedMandatory: string[];
  reasons: string[];
  byDimension: Record<string, { earned: number; possible: number; pct: number | null }>;
}
export interface QualityView {
  evidence: { id: string; title: string; kind: string; status: string };
  configured: boolean;
  checklist: {
    versionId: string;
    version: number;
    passMarkPct: number;
    items: ChecklistItem[];
  } | null;
  latest: {
    seq: number;
    at: string;
    by: string;
    passed: boolean;
    score: QualityScore;
    answers: Record<string, string>;
    notes: Record<string, string>;
  } | null;
  history: Array<{ seq: number; at: string; passed: boolean; score: QualityScore }>;
  stale: boolean;
}
export interface QualityQueue {
  rows: Array<{
    evidenceId: string;
    title: string;
    portfolioId: string;
    status: string;
    reason: "never_checked" | "older_checklist" | "failed";
  }>;
  total: number;
}

export interface KeyRow {
  id: string;
  name: string;
  prefix: string;
  roles: string[];
  actorId: string;
  createdAt: string;
  expiresAt?: string;
  lastUsedAt?: string;
  lastUsedIp?: string;
  useCount: number;
  ipAllowlist?: string[];
  status: "active" | "expired" | "revoked";
}
export interface HookRow {
  id: string;
  url: string;
  description: string;
  events: string[];
  active: boolean;
  allowPrivateNetwork: boolean;
  failureStreak: number;
  disabledReason?: string;
  lastDeliveryAt?: string;
  lastStatus?: string;
  deliveries: { pending: number; delivered: number; failed: number };
}
export interface DeliveryRow {
  id: string;
  eventType: string;
  status: string;
  createdAt: string;
  attempts: Array<{ at: string; ok: boolean; status: number; ms: number; error?: string }>;
}
export interface PlatformOverview {
  keys: KeyRow[];
  webhooks: HookRow[];
  roles: string[];
  queue: Record<string, number>;
  events: { last: number };
  loop: {
    passes: number;
    failures: number;
    lastDurationMs: number;
    lastError: string | null;
    lastPassAt: string | null;
  } | null;
  uptimeSec: number;
  node: string;
  env: string;
}
