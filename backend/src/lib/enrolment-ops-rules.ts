// A32 ENR006-008,012-015,017-020,022,025,027-030 — pure enrolment operations rules (no prisma import).
export const ENROLMENT_STATUSES = ["in_progress", "completed", "failed", "withdrawn"] as const;
export type EnrolmentStatus = (typeof ENROLMENT_STATUSES)[number];

/** ENR013: which status moves are legal. A withdrawn or failed student can be put back in progress by the registrar. */
const MOVES: Record<string, string[]> = {
  in_progress: ["completed", "failed", "withdrawn"],
  completed: [],
  failed: ["in_progress"],
  withdrawn: ["in_progress"],
};
export function transitionProblem(from: string, to: string): string | null {
  if (!(ENROLMENT_STATUSES as readonly string[]).includes(to))
    return "That is not an enrolment status.";
  if (from === to) return `The enrolment is already ${to.replace("_", " ")}.`;
  if (!(MOVES[from] ?? []).includes(to))
    return `An enrolment that is ${from.replace("_", " ")} cannot move to ${to.replace("_", " ")}.`;
  return null;
}
export function requiresReason(to: string): boolean {
  return to === "withdrawn" || to === "failed";
}

// ENR012 — enrolment start and end dates
export type Window = { startsAt: Date | null; endsAt: Date | null };
export function windowProblem(w: Window, now = new Date()): string | null {
  if (!w.startsAt && !w.endsAt) return "Give a start date, an end date, or both.";
  if (w.startsAt && w.endsAt && w.endsAt.getTime() <= w.startsAt.getTime())
    return "The end date must be after the start date.";
  if (w.endsAt && w.endsAt.getTime() < now.getTime() - 86_400_000)
    return "The end date is already in the past.";
  if (w.startsAt && w.endsAt && w.endsAt.getTime() - w.startsAt.getTime() > 3 * 366 * 86_400_000)
    return "An enrolment window cannot be longer than three years.";
  return null;
}
export function windowState(w: Window | null, now: Date): "open" | "not_started" | "ended" {
  if (!w) return "open";
  if (w.startsAt && now.getTime() < w.startsAt.getTime()) return "not_started";
  if (w.endsAt && now.getTime() > w.endsAt.getTime()) return "ended";
  return "open";
}

// ENR018/019/028 — suspension reasons and what the student is told
export const HOLD_REASONS = {
  fees: {
    label: "Unpaid fees",
    student:
      "Your access to this course is paused because there is a fee balance on your account. Please contact the finance office; access returns once it is cleared.",
  },
  conduct: {
    label: "Conduct case",
    student:
      "Your access to this course is paused while a student conduct matter is reviewed. Please contact the registry for the next steps.",
  },
  integrity: {
    label: "Academic integrity",
    student:
      "Your access to this course is paused while an academic integrity matter is reviewed. Please contact your course coordinator.",
  },
  documents: {
    label: "Missing documents",
    student:
      "Your access to this course is paused because required documents are missing. Please submit them to the registry.",
  },
  attendance: {
    label: "Attendance",
    student:
      "Your access to this course is paused because of an attendance concern. Please speak to your trainer or the registry.",
  },
  other: {
    label: "Other",
    student: "Your access to this course is paused. Please contact the registry for details.",
  },
} as const;
export type HoldReason = keyof typeof HOLD_REASONS;
export const isHoldReason = (x: string): x is HoldReason => x in HOLD_REASONS;
export function holdProblem(input: {
  reasonCode: string;
  staffNote?: string | null;
}): string | null {
  if (!isHoldReason(input.reasonCode)) return "Pick a reason from the list.";
  if (input.reasonCode === "other" && !(input.staffNote ?? "").trim())
    return "Say what the reason is when you choose Other.";
  return null;
}
export const studentExplanation = (code: string, custom?: string | null): string =>
  (custom && custom.trim()) ||
  (isHoldReason(code) ? HOLD_REASONS[code].student : HOLD_REASONS.other.student);
export function liftProblem(h: { status: string }, note: string | null | undefined): string | null {
  if (h.status !== "active") return "This restriction is already lifted.";
  if (!(note ?? "").trim()) return "Say why access is being restored.";
  return null;
}

// ENR027 — institution-approved access policy
export type AccessPolicy = {
  blockWithdrawn: boolean;
  allowCompletedReadOnly: boolean;
  allowFailedReadOnly: boolean;
  enforceWindows: boolean;
  enforceHolds: boolean;
};
export const DEFAULT_POLICY: AccessPolicy = {
  blockWithdrawn: true,
  allowCompletedReadOnly: true,
  allowFailedReadOnly: true,
  enforceWindows: true,
  enforceHolds: true,
};
export function normalisePolicy(raw: unknown): AccessPolicy {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pick = (k: keyof AccessPolicy) =>
    typeof o[k] === "boolean" ? (o[k] as boolean) : DEFAULT_POLICY[k];
  return {
    blockWithdrawn: pick("blockWithdrawn"),
    allowCompletedReadOnly: pick("allowCompletedReadOnly"),
    allowFailedReadOnly: pick("allowFailedReadOnly"),
    enforceWindows: pick("enforceWindows"),
    enforceHolds: pick("enforceHolds"),
  };
}
export type AccessInput = {
  status: string;
  window: Window | null;
  activeHold: { reasonCode: string; studentMessage: string } | null;
  policy: AccessPolicy;
  now: Date;
};
export type AccessDecision = {
  allowed: boolean;
  reasonCode: string;
  studentMessage: string | null;
};
export function decideAccess(i: AccessInput): AccessDecision {
  if (i.policy.enforceHolds && i.activeHold)
    return {
      allowed: false,
      reasonCode: `hold:${i.activeHold.reasonCode}`,
      studentMessage: i.activeHold.studentMessage,
    };
  if (i.status === "withdrawn" && i.policy.blockWithdrawn)
    return {
      allowed: false,
      reasonCode: "withdrawn",
      studentMessage:
        "You have withdrawn from this course, so its content is no longer available. Contact the registry if this is a mistake.",
    };
  if (i.status === "completed" && !i.policy.allowCompletedReadOnly)
    return {
      allowed: false,
      reasonCode: "completed",
      studentMessage: "This course is complete and its content is closed.",
    };
  if (i.status === "failed" && !i.policy.allowFailedReadOnly)
    return {
      allowed: false,
      reasonCode: "failed",
      studentMessage:
        "Access to this course closed after the result. Contact the registry about a retake.",
    };
  if (i.policy.enforceWindows) {
    const st = windowState(i.window, i.now);
    if (st === "not_started")
      return {
        allowed: false,
        reasonCode: "window_not_started",
        studentMessage: `Your access to this course opens on ${i.window!.startsAt!.toISOString().slice(0, 10)}.`,
      };
    if (st === "ended")
      return {
        allowed: false,
        reasonCode: "window_ended",
        studentMessage: `Your access to this course ended on ${i.window!.endsAt!.toISOString().slice(0, 10)}. Contact the registry to ask for an extension.`,
      };
  }
  return { allowed: true, reasonCode: "ok", studentMessage: null };
}

// ENR015 — late enrolment
export function lateness(
  semesterStart: Date | null,
  now: Date,
  graceDays = 14,
): { late: boolean; daysLate: number } {
  if (!semesterStart) return { late: false, daysLate: 0 };
  const days = Math.floor((now.getTime() - semesterStart.getTime()) / 86_400_000);
  return { late: days > graceDays, daysLate: Math.max(0, days - graceDays) };
}
export function lateRequestProblem(input: { reason: string; daysLate: number }): string | null {
  if ((input.reason ?? "").trim().length < 10)
    return "Explain why the enrolment is late (at least a sentence).";
  if (input.daysLate > 60)
    return "Enrolment is more than 60 days late; it needs a registrar exception instead.";
  return null;
}
export function lateDecisionProblem(
  status: string,
  approve: boolean,
  note: string | null | undefined,
): string | null {
  if (status !== "pending") return "This request has already been decided.";
  if (!approve && !(note ?? "").trim())
    return "Give a reason when refusing so the student can be told.";
  return null;
}

// ENR025 — exceptions
export const EXCEPTION_KINDS = [
  "prerequisite_waiver",
  "capacity_override",
  "programme_mismatch",
  "duplicate_resolution",
  "other",
] as const;
export function exceptionProblem(i: { kind: string; reason: string }): string | null {
  if (!(EXCEPTION_KINDS as readonly string[]).includes(i.kind))
    return "Pick the kind of exception.";
  if ((i.reason ?? "").trim().length < 10) return "Explain the exception so it can be reviewed.";
  return null;
}
export function resolutionProblem(
  status: string,
  raisedById: string,
  resolverId: string,
  note: string | null | undefined,
): string | null {
  if (status !== "open") return "This exception is already resolved.";
  if (raisedById === resolverId) return "A different person must resolve an exception you raised.";
  if (!(note ?? "").trim()) return "Record the outcome.";
  return null;
}

// ENR017 — audit access
export function auditAccessProblem(
  i: { purpose: string; expiresAt: Date; studentId?: string | null; courseId?: string | null },
  now = new Date(),
): string | null {
  if (!i.studentId && !i.courseId) return "Choose the student or the course the auditor may see.";
  if ((i.purpose ?? "").trim().length < 10) return "State the audit purpose.";
  if (i.expiresAt.getTime() <= now.getTime()) return "The expiry must be in the future.";
  if (i.expiresAt.getTime() > now.getTime() + 30 * 86_400_000)
    return "Audit access lasts at most 30 days.";
  return null;
}
export const auditAccessActive = (g: { expiresAt: Date; revokedAt: Date | null }, now: Date) =>
  !g.revokedAt && g.expiresAt.getTime() > now.getTime();

// ENR006 — cohort and class allocation
export function allocationProblem(i: {
  cohortCode?: string | null;
  classGroup?: string | null;
}): string | null {
  if (!i.cohortCode && !i.classGroup) return "Give a cohort, a class group, or both.";
  if (i.cohortCode && !/^[A-Za-z0-9][A-Za-z0-9-]{1,19}$/.test(i.cohortCode))
    return "Cohort codes use letters, numbers and hyphens (2-20 characters).";
  if (i.classGroup && !/^[A-Za-z0-9][A-Za-z0-9 -]{0,29}$/.test(i.classGroup))
    return "Class group names use letters, numbers, spaces and hyphens (up to 30 characters).";
  return null;
}
export function groupCounts(rows: { cohortCode: string | null; classGroup: string | null }[]) {
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = `${r.cohortCode ?? "—"} / ${r.classGroup ?? "—"}`;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m]
    .map(([group, count]) => ({ group, count }))
    .sort((a, b) => b.count - a.count || a.group.localeCompare(b.group));
}

// ENR007/008/022 — synchronisation
export function transferProblem(i: {
  status: string;
  fromCourseId: string | null;
  toCourseId: string;
  toUnitId: string;
  unitId: string;
}): string | null {
  if (i.status !== "in_progress") return "Only a live enrolment can be moved to another course.";
  if (i.toUnitId !== i.unitId) return "The new course must belong to the same unit.";
  if (i.fromCourseId === i.toCourseId) return "The student is already in that course.";
  return null;
}
export function completionReady(i: {
  status: string;
  percentComplete: number;
  requiredPercent?: number;
}): boolean {
  return i.status === "in_progress" && i.percentComplete >= (i.requiredPercent ?? 100);
}

// ENR020 — change notifications
export type ChangeKind =
  | "status"
  | "suspended"
  | "restored"
  | "transferred"
  | "window"
  | "allocated"
  | "late_decision";
export function changeNotice(
  kind: ChangeKind,
  d: { unit?: string; to?: string; message?: string; approved?: boolean },
): { title: string; body: string } {
  const u = d.unit ? ` in ${d.unit}` : "";
  switch (kind) {
    case "status":
      return {
        title: "Your enrolment changed",
        body: `Your enrolment${u} is now ${(d.to ?? "updated").replace("_", " ")}.`,
      };
    case "suspended":
      return { title: "Course access paused", body: d.message ?? `Your access${u} is paused.` };
    case "restored":
      return { title: "Course access restored", body: `Your access${u} has been restored.` };
    case "transferred":
      return {
        title: "You were moved to another course",
        body: `Your enrolment${u} was moved to ${d.to ?? "another course"}.`,
      };
    case "window":
      return {
        title: "Your access dates changed",
        body: `The dates for your access${u} were updated.`,
      };
    case "allocated":
      return {
        title: "Class allocation updated",
        body: `You were placed in ${d.to ?? "a class group"}${u}.`,
      };
    case "late_decision":
      return {
        title: d.approved ? "Late enrolment approved" : "Late enrolment not approved",
        body:
          d.message ??
          (d.approved
            ? `You are now enrolled${u}.`
            : `Your late enrolment request${u} was not approved.`),
      };
  }
}

// ENR014/030 — reconciliation and failure alerts
export type ReconRow = {
  enrollmentId: string;
  status: string;
  courseId: string | null;
  courseEngine: string | null;
  hasOpenFailure: boolean;
  hasActiveHold: boolean;
  windowEnded: boolean;
};
export type ReconIssue = { enrollmentId: string; issue: string };
export function reconcile(rows: ReconRow[]): {
  issues: ReconIssue[];
  totals: Record<string, number>;
} {
  const issues: ReconIssue[] = [];
  for (const r of rows) {
    if (r.hasOpenFailure)
      issues.push({
        enrollmentId: r.enrollmentId,
        issue: "An external sync for this enrolment failed and has not been repaired.",
      });
    if (r.status === "in_progress" && !r.courseId)
      issues.push({
        enrollmentId: r.enrollmentId,
        issue: "Live enrolment is not attached to a course.",
      });
    if (r.status === "withdrawn" && r.hasActiveHold)
      issues.push({
        enrollmentId: r.enrollmentId,
        issue: "A withdrawn enrolment still has an active access restriction.",
      });
    if (r.status === "in_progress" && r.windowEnded)
      issues.push({
        enrollmentId: r.enrollmentId,
        issue: "The access window ended but the enrolment is still in progress.",
      });
  }
  const totals: Record<string, number> = {};
  for (const r of rows) totals[r.status] = (totals[r.status] ?? 0) + 1;
  return { issues, totals };
}
export type FailureRow = {
  id: string;
  attempts: number;
  status: string;
  createdAt: Date;
  alertedAt: Date | null;
};
/** Open failures that have either failed three times or sat unrepaired for an hour, and not yet been alerted. */
export function failuresNeedingAlert(rows: FailureRow[], now: Date): FailureRow[] {
  return rows.filter(
    (r) =>
      r.status === "open" &&
      !r.alertedAt &&
      (r.attempts >= 3 || now.getTime() - r.createdAt.getTime() > 3_600_000),
  );
}
export function retryBackoffMinutes(attempts: number): number {
  return Math.min(240, 5 * 2 ** Math.max(0, attempts - 1));
}
