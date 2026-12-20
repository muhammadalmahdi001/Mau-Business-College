/** Shapes returned by the coordinator and administrator dashboard routes (batch F4, stream D). */
export interface Delta {
  current: number;
  previous: number;
  change: number;
  changePct: number | null;
  direction: "up" | "down" | "flat";
}
export interface CoordinatorDashboard {
  updatedAt: string;
  learners: number;
  coverage: { pct: number; covered: number; total: number };
  states: Array<{ state: string; count: number }>;
  flow: Array<{ weekStart: string; submitted: number; decided: number; verified: number }>;
  throughput: { submitted: Delta; decided: Delta };
  reviews: { open: number; overdue: number; capacity: number; usedPct: number | null };
  risk: { behind: number; idle: number; returned: number };
  atRisk: Array<{
    portfolioId: string;
    name: string;
    coveredPct: number;
    idleDays: number | null;
    reason: "behind" | "idle";
  }>;
  units: Array<{ id: string; code: string; title: string; coveredPct: number }>;
  appeals: { open: number; upheld: number; total: number };
  placements: { total: number; hoursSigned: number };
}
export interface CapacityPlan {
  assessors: Array<{
    assessorId: string;
    name: string;
    active: boolean;
    onLeave: boolean;
    capacity: number;
    open: number;
    usedPct: number | null;
    overdue: number;
    oldestDays: number;
    finished28: number;
    weeksToClear: number | null;
    room: number;
  }>;
  totals: { capacity: number; open: number; room: number; overloaded: number; onLeave: number };
}
export interface SlaReport {
  finished: number;
  onTimePct: number | null;
  medianDays: number | null;
  p90Days: number | null;
  meanDays: number | null;
  weekly: Array<{ weekStart: string; finished: number; onTimePct: number | null }>;
  buckets: Array<{ id: string; count: number }>;
  open: { total: number; overdue: number; escalated: number; maxLevel: number };
  byAssessor: Array<{
    assessorId: string;
    name: string;
    finished: number;
    medianDays: number;
    onTimePct: number;
  }>;
}
export interface ReportsIndex {
  reports: Array<{ kind: "learners" | "reviews" | "appeals"; rows: number }>;
  recent: Array<{ at: string; kind: string; by: string; rows: number }>;
}
export interface ExportResult {
  filename: string;
  rows: number;
  csv: string;
}

export interface AdminDashboard {
  updatedAt: string;
  health: {
    status: string;
    probesFailing: number;
    probes: number;
    backupAt: string | null;
    backupAgeDays: number | null;
  };
  users: {
    total: number;
    suspended: number;
    byRole: Array<{ role: string; count: number }>;
    signedInRecently: number;
  };
  sessions: { active: number };
  audit: {
    total: number;
    perDay: Array<{ day: string; count: number }>;
    families: Array<{ family: string; count: number }>;
  };
  queue: { pending: number; failed: number; sent: number };
  records: { portfolios: number; staff: number; units: number };
}
export interface SecurityView {
  days: number;
  denied: {
    total: number;
    perDay: Array<{ day: string; count: number }>;
    byReason: Array<{ reason: string; count: number }>;
    topActors: Array<{ actor: string; count: number }>;
  };
  sensitive: {
    total: number;
    recent: Array<{ at: string; actor: string; action: string; entityId: string }>;
  };
  exports: number;
  failedNotifications: number;
  chain: { entries: number };
}
export interface StorageView {
  files: { count: number; bytes: number; meanBytes: number };
  byKind: Array<{ kind: string; files: number; bytes: number }>;
  heaviest: Array<{ portfolioId: string; files: number; bytes: number }>;
  holds: {
    active: number;
    released: number;
    items: Array<{ id: string; scope: string; targetId: string; reason: string }>;
  };
  disposals: { proposed: number; approved: number; done: number };
  quarantine: number;
  orphans: number;
}
export interface QualityView {
  runs: {
    total: number;
    passed: number;
    failed: number;
    passRatePct: number | null;
    perDay: Array<{ day: string; count: number }>;
    recent: Array<{
      runId: string;
      code: string;
      profile: string;
      ok: boolean;
      failed: number;
      at: string;
    }>;
    meanFailed: number;
  };
  acceptance: {
    features: number;
    accepted: number;
    rejected: number;
    pending: number;
    history: number;
  };
  latest: Array<{ code: string; decision: string; at: string; by?: string }>;
}
