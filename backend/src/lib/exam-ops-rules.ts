// A32 EXM018,019,023,025,032,038,040,041,043,045,049,050 — pure examination operations rules (no prisma import).
export const INCIDENT_CATEGORIES = [
  "malpractice",
  "impersonation",
  "technical_failure",
  "disruption",
  "illness",
  "paper_error",
  "other",
] as const;
export const INCIDENT_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export function incidentProblem(
  i: { category: string; severity: string; description: string; occurredAt?: Date | null },
  now = new Date(),
): string | null {
  if (!(INCIDENT_CATEGORIES as readonly string[]).includes(i.category))
    return "Pick the kind of incident.";
  if (!(INCIDENT_SEVERITIES as readonly string[]).includes(i.severity))
    return "Pick how serious it is.";
  if ((i.description ?? "").trim().length < 15)
    return "Describe what happened (at least a sentence).";
  if (i.occurredAt && i.occurredAt.getTime() > now.getTime() + 60_000)
    return "The incident time cannot be in the future.";
  return null;
}
export const needsEscalation = (severity: string, category: string) =>
  severity === "critical" ||
  severity === "high" ||
  category === "malpractice" ||
  category === "impersonation";

// EXM038 — investigation
export const ENTRY_KINDS = ["note", "evidence", "interview", "finding", "outcome"] as const;
export function entryProblem(kind: string, body: string, incidentStatus: string): string | null {
  if (incidentStatus === "resolved") return "This incident is closed. Reopen it to add records.";
  if (!(ENTRY_KINDS as readonly string[]).includes(kind)) return "Pick the kind of record.";
  if ((body ?? "").trim().length < 5) return "Write the record.";
  return null;
}
export function closeIncidentProblem(
  entries: { kind: string }[],
  resolution: string,
): string | null {
  if (!(resolution ?? "").trim()) return "Record the resolution.";
  if (!entries.some((e) => e.kind === "finding"))
    return "Add a finding before closing the incident.";
  if (!entries.some((e) => e.kind === "outcome"))
    return "Add the outcome before closing the incident.";
  return null;
}

// EXM045 — policy
export type ExamPolicy = {
  maxExtraMinutes: number;
  secondApproverForTime: boolean;
  bankGrantsRequired: boolean;
  exportRequiresApproval: boolean;
  maxCopies: number;
  accessLogRetentionMonths: number;
  incidentRetentionMonths: number;
};
export const DEFAULT_EXAM_POLICY: ExamPolicy = {
  maxExtraMinutes: 120,
  secondApproverForTime: true,
  bankGrantsRequired: false,
  exportRequiresApproval: true,
  maxCopies: 3,
  accessLogRetentionMonths: 24,
  incidentRetentionMonths: 60,
};
export function normaliseExamPolicy(raw: unknown): ExamPolicy {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (k: keyof ExamPolicy, lo: number, hi: number) =>
    typeof o[k] === "number" && Number.isFinite(o[k] as number)
      ? Math.min(hi, Math.max(lo, Math.round(o[k] as number)))
      : (DEFAULT_EXAM_POLICY[k] as number);
  const bool = (k: keyof ExamPolicy) =>
    typeof o[k] === "boolean" ? (o[k] as boolean) : (DEFAULT_EXAM_POLICY[k] as boolean);
  return {
    maxExtraMinutes: num("maxExtraMinutes", 5, 480),
    secondApproverForTime: bool("secondApproverForTime"),
    bankGrantsRequired: bool("bankGrantsRequired"),
    exportRequiresApproval: bool("exportRequiresApproval"),
    maxCopies: num("maxCopies", 1, 50),
    accessLogRetentionMonths: num("accessLogRetentionMonths", 6, 120),
    incidentRetentionMonths: num("incidentRetentionMonths", 12, 240),
  };
}

// EXM023 — additional time
export function timeRequestProblem(
  i: { minutes: number; reason: string },
  p: ExamPolicy,
): string | null {
  if (!Number.isInteger(i.minutes) || i.minutes < 5) return "Ask for at least 5 minutes.";
  if (i.minutes > p.maxExtraMinutes)
    return `Extra time is capped at ${p.maxExtraMinutes} minutes by exam policy.`;
  if ((i.reason ?? "").trim().length < 10) return "Give the reason for the extra time.";
  return null;
}
export function timeDecisionProblem(
  r: { status: string; requestedById: string },
  approverId: string,
  approve: boolean,
  note: string | null | undefined,
  p: ExamPolicy,
): string | null {
  if (r.status !== "pending") return "This request has already been decided.";
  if (p.secondApproverForTime && r.requestedById === approverId)
    return "A different person must decide a request you raised.";
  if (!approve && !(note ?? "").trim()) return "Say why the request was refused.";
  return null;
}

// EXM025 — restricted paper access
export const CONTENT_LEVELS = ["staff_only", "invigilators", "open_to_candidates"] as const;
export function contentAccess(i: {
  level: string;
  releaseAt: Date | null;
  role: string;
  isCandidate: boolean;
  now: Date;
}): { allowed: boolean; message: string | null } {
  const staff = [
    "EXAMINATION_OFFICER",
    "SUPER_ADMIN",
    "TRAINER",
    "DEPARTMENT_HEAD",
    "PROGRAMME_COORDINATOR",
  ].includes(i.role);
  if (i.level === "staff_only" && !staff)
    return { allowed: false, message: "The paper is restricted to the examination team." };
  if (i.level === "invigilators" && !(staff || i.role === "EXTERNAL_EXAMINER"))
    return {
      allowed: false,
      message: "The paper is restricted to external examiners and the examination team.",
    };
  if (i.isCandidate && i.releaseAt && i.now.getTime() < i.releaseAt.getTime())
    return {
      allowed: false,
      message: `The paper opens on ${i.releaseAt.toISOString().slice(0, 16).replace("T", " ")} UTC.`,
    };
  return { allowed: true, message: null };
}
export function restrictionProblem(level: string): string | null {
  return (CONTENT_LEVELS as readonly string[]).includes(level)
    ? null
    : "Pick who may open the paper.";
}

// EXM032 — withholding
export const WITHHOLD_REASONS = [
  "fees",
  "integrity_case",
  "missing_attendance",
  "documents",
  "other",
] as const;
export function withholdProblem(i: { reasonCode: string; note?: string | null }): string | null {
  if (!(WITHHOLD_REASONS as readonly string[]).includes(i.reasonCode))
    return "Pick a reason from the list.";
  if (i.reasonCode === "other" && !(i.note ?? "").trim()) return "Say what the reason is.";
  return null;
}
export const withheldMessage = (reasonCode: string) =>
  reasonCode === "fees"
    ? "Your result is being held because of a fee balance. Please contact the finance office."
    : reasonCode === "integrity_case"
      ? "Your result is being held while an academic integrity matter is reviewed."
      : "Your result is being held. Please contact the examinations office.";
export const isWithheld = (
  holds: { status: string; reasonCode: string }[],
): { withheld: boolean; reasonCode: string | null } => {
  const h = holds.find((x) => x.status === "active");
  return h ? { withheld: true, reasonCode: h.reasonCode } : { withheld: false, reasonCode: null };
};

// EXM041 — export and print
export function exportRequestProblem(
  i: { kind: string; copies: number; reason: string },
  p: ExamPolicy,
): string | null {
  if (!["print", "export"].includes(i.kind)) return "Choose print or export.";
  if (!Number.isInteger(i.copies) || i.copies < 1) return "At least one copy.";
  if (i.copies > p.maxCopies) return `At most ${p.maxCopies} copies per request.`;
  if ((i.reason ?? "").trim().length < 5) return "Give the reason.";
  return null;
}
export function exportUseProblem(
  r: { status: string; requestedById: string; usedAt: Date | null },
  userId: string,
  p: ExamPolicy,
): string | null {
  if (!p.exportRequiresApproval) return null;
  if (r.requestedById !== userId) return "This approval belongs to someone else.";
  if (r.status !== "approved") return "This export has not been approved.";
  if (r.usedAt) return "This approval has already been used. Request another.";
  return null;
}
export function exportDecisionProblem(
  r: { status: string; requestedById: string },
  approverId: string,
  approve: boolean,
  note: string | null | undefined,
): string | null {
  if (r.status !== "requested") return "This request has already been decided.";
  if (r.requestedById === approverId) return "A different person must approve your request.";
  if (!approve && !(note ?? "").trim()) return "Say why it was refused.";
  return null;
}

// EXM043 — bank access
export function bankAccess(i: {
  grants: { unitId: string; permission: string; expiresAt: Date | null; revokedAt: Date | null }[];
  unitId: string;
  need: "view" | "edit";
  policy: ExamPolicy;
  role: string;
  now: Date;
}): boolean {
  if (!i.policy.bankGrantsRequired) return true;
  if (["SUPER_ADMIN", "EXAMINATION_OFFICER"].includes(i.role)) return true;
  return i.grants.some(
    (g) =>
      g.unitId === i.unitId &&
      !g.revokedAt &&
      (!g.expiresAt || g.expiresAt.getTime() > i.now.getTime()) &&
      (i.need === "view" || g.permission === "edit"),
  );
}
export function bankGrantProblem(
  i: { permission: string; expiresAt?: Date | null },
  now = new Date(),
): string | null {
  if (!["view", "edit"].includes(i.permission)) return "Choose view or edit.";
  if (i.expiresAt && i.expiresAt.getTime() <= now.getTime())
    return "The expiry must be in the future.";
  return null;
}

// EXM049 — retention
export const retentionCutoff = (now: Date, months: number) => {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d;
};
export function retentionSummary(
  counts: { accessLogs: number; closedIncidents: number },
  p: ExamPolicy,
  now: Date,
) {
  return {
    accessLogCutoff: retentionCutoff(now, p.accessLogRetentionMonths).toISOString(),
    incidentCutoff: retentionCutoff(now, p.incidentRetentionMonths).toISOString(),
    ...counts,
  };
}

// EXM050 — security review
export function securityRating(m: {
  openCriticalIncidents: number;
  unreviewedFlags: number;
  deniedAccess: number;
  unusedApprovals: number;
  withheldResults: number;
}): { rating: "good" | "attention" | "risk"; reasons: string[] } {
  const reasons: string[] = [];
  if (m.openCriticalIncidents > 0)
    reasons.push(`${m.openCriticalIncidents} critical or high incident(s) still open`);
  if (m.unreviewedFlags > 10) reasons.push(`${m.unreviewedFlags} security flags not reviewed`);
  if (m.deniedAccess > 20) reasons.push(`${m.deniedAccess} refused paper accesses in the period`);
  if (m.unusedApprovals > 0) reasons.push(`${m.unusedApprovals} approved export(s) never used`);
  const rating =
    m.openCriticalIncidents > 0 || m.unreviewedFlags > 50
      ? "risk"
      : reasons.length
        ? "attention"
        : "good";
  return { rating, reasons };
}
