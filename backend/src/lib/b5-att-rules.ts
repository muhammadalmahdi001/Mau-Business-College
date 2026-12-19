// B5 ATT-011 workplace visits and ATT-012 incident escalation. Pure (no database).
export const DAY = 86_400_000;
export const MODES = [
  { id: "on_site", label: "On site" },
  { id: "virtual", label: "Video call" },
  { id: "phone", label: "Phone call" },
] as const;
export const CHECKS = [
  { id: "supervisorMet", label: "Met the workplace supervisor" },
  { id: "safetyOk", label: "Workplace is safe for the student" },
  { id: "tasksMatchPlan", label: "Tasks match the attachment plan" },
  { id: "logbookReviewed", label: "Logbook reviewed with the student" },
  { id: "studentInterviewed", label: "Spoke to the student alone" },
] as const;
export type Checks = {
  supervisorMet: boolean;
  safetyOk: boolean;
  tasksMatchPlan: boolean;
  logbookReviewed: boolean;
  studentInterviewed: boolean;
};
/** The outcome is worked out from the checks, never typed in: an unsafe workplace is unsafe, two or more other failures are concerns. */
export function outcomeOf(c: Checks): "satisfactory" | "concerns" | "unsafe" {
  if (!c.safetyOk) return "unsafe";
  return [c.supervisorMet, c.tasksMatchPlan, c.logbookReviewed, c.studentInterviewed].filter(
    (x) => !x,
  ).length >= 2
    ? "concerns"
    : "satisfactory";
}
export type VisitInput = {
  visitedAt: Date;
  mode: string;
  summary: string;
  checks: Checks;
  followUpBy: Date | null;
};
export function visitProblem(
  v: VisitInput,
  p: { startDate: Date; endDate: Date; status: string },
  now: Date,
): string | null {
  if (!["active", "completed"].includes(p.status))
    return `A ${p.status} placement cannot be visited yet.`;
  if (!MODES.some((m) => m.id === v.mode)) return "Choose how the visit was done.";
  if (Number.isNaN(v.visitedAt.getTime())) return "Choose the visit date.";
  if (v.visitedAt.getTime() > now.getTime() + DAY) return "A visit cannot be in the future.";
  if (v.visitedAt.getTime() < p.startDate.getTime() - 7 * DAY)
    return "The visit is more than a week before the placement began.";
  if (v.visitedAt.getTime() > p.endDate.getTime() + 14 * DAY)
    return "The visit is more than two weeks after the placement ended.";
  if (v.summary.trim().length < 40)
    return "Write what you saw and discussed in at least 40 characters.";
  const o = outcomeOf(v.checks);
  if (o !== "satisfactory") {
    if (!v.followUpBy)
      return o === "unsafe"
        ? "An unsafe workplace needs a follow-up date within 14 days."
        : "Concerns need a follow-up date within 30 days.";
    const days = (v.followUpBy.getTime() - v.visitedAt.getTime()) / DAY;
    if (days < 0) return "The follow-up cannot be before the visit.";
    if (days > (o === "unsafe" ? 14 : 30))
      return `The follow-up must be within ${o === "unsafe" ? 14 : 30} days of the visit.`;
  }
  return null;
}
export type VisitClock = {
  state: "not_required" | "on_track" | "due_soon" | "overdue";
  dueBy: Date | null;
  lastVisit: Date | null;
};
/** A placement of 8 weeks or more needs a first visit within 4 weeks of starting, then one at least every 6 weeks. Shorter ones need one visit. */
export function visitClock(
  p: { startDate: Date; endDate: Date; status: string },
  visits: Date[],
  now: Date,
): VisitClock {
  if (p.status !== "active") return { state: "not_required", dueBy: null, lastVisit: null };
  const last = visits.length ? new Date(Math.max(...visits.map((d) => d.getTime()))) : null;
  const weeks = (p.endDate.getTime() - p.startDate.getTime()) / (7 * DAY);
  const dueBy = last
    ? new Date(last.getTime() + (weeks >= 8 ? 42 : weeks * 7) * DAY)
    : new Date(
        p.startDate.getTime() + (weeks >= 8 ? 28 : Math.max(7, Math.floor(weeks * 3.5))) * DAY,
      );
  if (last && dueBy.getTime() >= p.endDate.getTime())
    return { state: "on_track", dueBy: null, lastVisit: last };
  const days = (dueBy.getTime() - now.getTime()) / DAY;
  return {
    state: days < 0 ? "overdue" : days <= 7 ? "due_soon" : "on_track",
    dueBy,
    lastVisit: last,
  };
}
export const KINDS = [
  { id: "injury", label: "Injury or illness" },
  { id: "harassment", label: "Harassment or abuse" },
  { id: "unsafe_conditions", label: "Unsafe conditions" },
  { id: "absence", label: "Absence from the workplace" },
  { id: "misconduct", label: "Misconduct" },
  { id: "other", label: "Something else" },
] as const;
export const SEVERITIES = [
  { id: "minor", label: "Minor" },
  { id: "serious", label: "Serious" },
  { id: "critical", label: "Critical" },
] as const;
/** How long the officer has to escalate. Minor incidents are handled by the officer. */
export const ESCALATE_WITHIN_HOURS: Record<string, number | null> = {
  minor: null,
  serious: 72,
  critical: 24,
};
export const ESCALATE_TO: Record<string, string[]> = {
  serious: ["REGISTRAR", "DEPUTY_PRINCIPAL", "PRINCIPAL"],
  critical: ["PRINCIPAL"],
};
export const escalateDue = (severity: string, reportedAt: Date) => {
  const h = ESCALATE_WITHIN_HOURS[severity];
  return h ? new Date(reportedAt.getTime() + h * 3_600_000) : null;
};
/** Harassment and injury are never minor on their own: the reporter may not under-rate them. */
export const floorSeverity = (kind: string, severity: string) =>
  kind === "harassment" && severity === "minor" ? "serious" : severity;
export function incidentProblem(
  i: { kind: string; severity: string; description: string; occurredAt: Date },
  now: Date,
): string | null {
  if (!KINDS.some((k) => k.id === i.kind)) return "Choose what happened.";
  if (!SEVERITIES.some((s) => s.id === i.severity)) return "Choose how serious it is.";
  if (i.description.trim().length < 30)
    return "Describe what happened in at least 30 characters: who, where and when.";
  if (Number.isNaN(i.occurredAt.getTime()) || i.occurredAt.getTime() > now.getTime() + 3_600_000)
    return "Choose when it happened (not in the future).";
  if (now.getTime() - i.occurredAt.getTime() > 365 * DAY) return "That is more than a year ago.";
  return null;
}
export const FLOW: Record<string, string[]> = {
  reported: ["escalated", "resolved"],
  escalated: ["resolved"],
  resolved: ["closed"],
  closed: [],
};
export const canMove = (from: string, to: string) => (FLOW[from] ?? []).includes(to);
/** Serious and critical incidents cannot be resolved by the officer who handled them without escalation; they go up first. */
export function resolveProblem(i: {
  severity: string;
  status: string;
  role: string;
  resolution: string;
}): string | null {
  if (i.resolution.trim().length < 30)
    return "Write how it was resolved in at least 30 characters.";
  if (i.severity !== "minor" && i.status !== "escalated")
    return "A serious or critical incident must be escalated before it can be resolved.";
  if (
    i.severity !== "minor" &&
    !(ESCALATE_TO[i.severity] ?? []).concat("SUPER_ADMIN").includes(i.role)
  )
    return `Only ${i.severity === "critical" ? "the Principal" : "the Registrar, Deputy Principal or Principal"} can resolve a ${i.severity} incident.`;
  return null;
}
export const mayClose = (severity: string, role: string) =>
  (severity === "critical"
    ? ["PRINCIPAL", "SUPER_ADMIN"]
    : ["ATTACHMENT_OFFICER", "REGISTRAR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"]
  ).includes(role);
export type IncClock = { state: "none" | "on_time" | "overdue" | "done"; hoursLeft: number | null };
export function incClock(status: string, due: Date | null, now: Date): IncClock {
  if (!due) return { state: "none", hoursLeft: null };
  if (status !== "reported") return { state: "done", hoursLeft: null };
  const h = Math.floor((due.getTime() - now.getTime()) / 3_600_000);
  return { state: h < 0 ? "overdue" : "on_time", hoursLeft: h };
}
export const incidentCode = (n: number, now: Date) =>
  `ATI-${now.getUTCFullYear()}-${String(n).padStart(3, "0")}`;
