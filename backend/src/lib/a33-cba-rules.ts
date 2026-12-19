// A33 cluster 4 — pure rules for competency-based assessment: scenarios, evidence resubmission/authenticity/currency/validity, assessor authorisation, moderation, practical sessions, retention and audit export. No prisma import.
import { createHash } from "node:crypto";
import { moderationSample } from "./assignment-engine.js";
const DAY = 86_400_000;
// CBA004
export const SCENARIO_TYPES = ["simulated", "workplace", "role_play", "case_study"] as const;
export function scenarioProblem(i: {
  title: string;
  context: string;
  tasks: { text: string }[];
  workplaceType: string;
}): string | null {
  if (!(i.title ?? "").trim() || i.title.length > 160) return "Give the scenario a short title.";
  if ((i.context ?? "").trim().length < 30)
    return "Describe the workplace context (at least a couple of sentences).";
  if (!(SCENARIO_TYPES as readonly string[]).includes(i.workplaceType))
    return "Pick simulated, workplace, role_play or case_study.";
  if (!Array.isArray(i.tasks) || i.tasks.length < 1 || i.tasks.length > 15)
    return "A scenario has 1 to 15 tasks.";
  if (i.tasks.some((t) => (t.text ?? "").trim().length < 8))
    return "Each task needs a clear instruction.";
  return null;
}
export function scenarioRunProblem(
  i: {
    scenarioStatus: string;
    scheduledFor: Date;
    assessorAuthorised: boolean;
    alreadyBooked: boolean;
  },
  now: Date,
): string | null {
  if (i.scenarioStatus !== "published") return "Publish the scenario before booking candidates.";
  if (i.scheduledFor.getTime() < now.getTime() + 3_600_000) return "Book at least an hour ahead.";
  if (!i.assessorAuthorised) return "That assessor is not authorised for this competency.";
  if (i.alreadyBooked) return "This candidate already has an open booking for the scenario.";
  return null;
}
export function scenarioOutcomeProblem(i: {
  status: string;
  observations: { task: number; met: boolean }[];
  taskCount: number;
  outcome: string;
}): string | null {
  if (i.status !== "booked") return "This sitting is already completed or cancelled.";
  if (!["competent", "not_yet_competent"].includes(i.outcome))
    return "Record competent or not_yet_competent.";
  const seen = new Set(i.observations.map((o) => o.task));
  if (seen.size !== i.taskCount || i.observations.some((o) => o.task < 1 || o.task > i.taskCount))
    return "Record an observation for every task.";
  if (i.outcome === "competent" && i.observations.some((o) => !o.met))
    return "A candidate with an unmet task cannot be marked competent.";
  return null;
}
// CBA010 / CBA022
export const DECLARATION_TEXT =
  "I declare that this evidence is my own work, was produced by me in the circumstances described, and is a true record.";
export const declarationProblem = (statement: string) =>
  statement.trim() === DECLARATION_TEXT ? null : "Sign the declaration exactly as written.";
export const AUTH_METHODS = [
  "interview",
  "work_sample",
  "third_party",
  "plagiarism_check",
  "observation",
] as const;
export function authenticityReviewProblem(i: {
  method: string;
  outcome: string;
  note: string | null;
  hasDeclaration: boolean;
}): string | null {
  if (!(AUTH_METHODS as readonly string[]).includes(i.method))
    return "Say how authenticity was checked.";
  if (!["authentic", "doubtful", "not_authentic"].includes(i.outcome))
    return "Record authentic, doubtful or not_authentic.";
  if (i.outcome !== "authentic" && (i.note ?? "").trim().length < 10)
    return "Describe what raised the concern.";
  if (!i.hasDeclaration) return "The candidate has not signed the authenticity declaration yet.";
  return null;
}
// CBA015
export const MAX_EVIDENCE_ATTEMPTS = 3;
export function resubmissionProblem(i: {
  status: string;
  attemptsSoFar: number;
  description: string;
  fileCount: number;
  url: string | null;
}): string | null {
  if (i.status !== "rejected") return "Only rejected evidence can be resubmitted.";
  if (i.attemptsSoFar >= MAX_EVIDENCE_ATTEMPTS - 1)
    return `Evidence can be resubmitted twice (${MAX_EVIDENCE_ATTEMPTS} attempts in all).`;
  if ((i.description ?? "").trim().length < 15) return "Say what you changed or added.";
  if (i.fileCount === 0 && !i.url) return "Attach new files or give a link.";
  return null;
}
// CBA017
export function authorizationProblem(
  i: { validFrom: Date; validTo: Date; qualificationRef: string; awardingBody: string },
  now: Date,
): string | null {
  if (!(i.qualificationRef ?? "").trim() || !(i.awardingBody ?? "").trim())
    return "Record the qualification and the awarding body.";
  if (i.validTo.getTime() <= i.validFrom.getTime()) return "Valid-to must be after valid-from.";
  if (i.validTo.getTime() <= now.getTime()) return "That authorisation has already expired.";
  if (i.validTo.getTime() - i.validFrom.getTime() > 5 * 365 * DAY)
    return "Authorisations run for at most five years.";
  return null;
}
export const authorizationActive = (
  a: { status: string; validFrom: Date; validTo: Date },
  now: Date,
) =>
  a.status === "active" &&
  a.validFrom.getTime() <= now.getTime() &&
  now.getTime() < a.validTo.getTime();
// CBA023
export const DEFAULT_CURRENCY_MONTHS = 24;
export function currencyStatus(
  evidenceDate: Date,
  maxAgeMonths: number,
  now: Date,
): "current" | "stale" {
  const lim = new Date(now);
  lim.setUTCMonth(lim.getUTCMonth() - maxAgeMonths);
  return evidenceDate.getTime() >= lim.getTime() ? "current" : "stale";
}
export function currencyProblem(
  i: { evidenceDate: Date; maxAgeMonths: number },
  now: Date,
): string | null {
  if (i.evidenceDate.getTime() > now.getTime()) return "The evidence date is in the future.";
  if (!Number.isInteger(i.maxAgeMonths) || i.maxAgeMonths < 3 || i.maxAgeMonths > 120)
    return "Maximum age is between 3 and 120 months.";
  return null;
}
// CBA021 — VASC
export function validityOutcome(v: {
  valid: boolean;
  authentic: boolean;
  sufficient: boolean;
  current: boolean;
}): { decision: "accepted" | "rejected"; failed: string[] } {
  const failed = (["valid", "authentic", "sufficient", "current"] as const).filter((k) => !v[k]);
  return { decision: failed.length ? "rejected" : "accepted", failed };
}
export function validityProblem(i: {
  status: string;
  hasDeclaration: boolean;
  authenticityOutcome: string | null;
  currencyStatus: string | null;
  v: { valid: boolean; authentic: boolean; sufficient: boolean; current: boolean };
  note: string | null;
}): string | null {
  if (i.status !== "pending")
    return "This evidence is already decided; the candidate must resubmit.";
  const o = validityOutcome(i.v);
  if (o.decision === "accepted") {
    if (!i.hasDeclaration)
      return "Accepted evidence needs the candidate's authenticity declaration.";
    if (i.authenticityOutcome !== "authentic")
      return "Record an authenticity review (outcome authentic) before accepting.";
    if (i.currencyStatus !== "current")
      return "Record a currency review (current) before accepting.";
  } else if ((i.note ?? "").trim().length < 10)
    return `Explain what was not ${o.failed.join(" / ")} so the candidate can fix it.`;
  return null;
}
// CBA024 / CBA025
export function pickModerationSample(
  evidenceIds: string[],
  percent: number,
  seed: string,
  minimum = 1,
): string[] {
  if (!evidenceIds.length) return [];
  const sample = moderationSample(evidenceIds, percent, seed);
  return sample.length >= minimum
    ? sample
    : moderationSample(evidenceIds, Math.ceil((minimum / evidenceIds.length) * 100), seed);
}
export function moderationProblem(i: {
  status: string;
  assessorId: string;
  moderatorId: string;
  outcome: string;
  note: string | null;
}): string | null {
  if (i.status !== "pending") return "This sample is already moderated.";
  if (i.assessorId === i.moderatorId) return "A moderator cannot moderate their own assessment.";
  if (!["agree", "disagree", "refer"].includes(i.outcome))
    return "Record agree, disagree or refer.";
  if (i.outcome !== "agree" && (i.note ?? "").trim().length < 10)
    return "Explain the disagreement or why it is referred.";
  return null;
}
export function independentReviewProblem(i: {
  reviewerId: string;
  assessorId: string | null;
  moderatorId: string | null;
  studentUserId: string | null;
  outcome: string;
  note: string;
}): string | null {
  if ([i.assessorId, i.moderatorId, i.studentUserId].includes(i.reviewerId))
    return "The reviewer must be independent of the candidate, the assessor and the moderator.";
  if (!["upheld", "overturned", "refer_back"].includes(i.outcome))
    return "Record upheld, overturned or refer_back.";
  if ((i.note ?? "").trim().length < 15) return "Give reasons for the review outcome.";
  return null;
}
// CBA029 / 030 / 032
export function practicalSessionProblem(
  i: {
    startsAt: Date;
    endsAt: Date;
    capacity: number;
    venue: string;
    assessorClash: boolean;
    venueClash: boolean;
  },
  now: Date,
): string | null {
  if (!(i.venue ?? "").trim()) return "Name the workshop or venue.";
  if (
    i.endsAt.getTime() <= i.startsAt.getTime() ||
    i.endsAt.getTime() - i.startsAt.getTime() > 10 * 3_600_000
  )
    return "A session lasts up to 10 hours and must end after it starts.";
  if (i.startsAt.getTime() < now.getTime() + 3_600_000) return "Schedule at least an hour ahead.";
  if (!Number.isInteger(i.capacity) || i.capacity < 1 || i.capacity > 60)
    return "Capacity is between 1 and 60 candidates.";
  if (i.assessorClash) return "The assessor has another session at that time.";
  if (i.venueClash) return "The venue is already booked at that time.";
  return null;
}
export const bookingProblem = (i: {
  status: string;
  booked: number;
  capacity: number;
  already: boolean;
}) =>
  i.status !== "scheduled"
    ? "This session is not open for booking."
    : i.already
      ? "The candidate is already booked."
      : i.booked >= i.capacity
        ? "The session is full."
        : null;
export const ATTENDANCE_STATES = ["present", "absent", "late", "excused"] as const;
export function attendanceProblem(i: {
  state: string;
  sessionStart: Date;
  now: Date;
  booked: boolean;
}): string | null {
  if (!i.booked) return "That candidate is not booked on this session.";
  if (!(ATTENDANCE_STATES as readonly string[]).includes(i.state))
    return "Record present, absent, late or excused.";
  if (i.now.getTime() < i.sessionStart.getTime() - 30 * 60_000)
    return "Attendance opens 30 minutes before the session.";
  return null;
}
export const INCIDENT_KINDS = ["safety", "injury", "equipment", "misconduct", "other"] as const;
export const incidentSeverity = (kind: string, injuryOrDanger: boolean) =>
  kind === "injury" || injuryOrDanger
    ? "high"
    : kind === "safety" || kind === "misconduct"
      ? "medium"
      : "low";
export function incidentProblem(i: {
  kind: string;
  description: string;
  severity: string;
}): string | null {
  if (!(INCIDENT_KINDS as readonly string[]).includes(i.kind)) return "Pick the kind of incident.";
  if ((i.description ?? "").trim().length < 20)
    return "Describe what happened (at least a sentence or two).";
  if (!["low", "medium", "high"].includes(i.severity)) return "Severity is low, medium or high.";
  return null;
}
export const incidentCloseProblem = (i: {
  status: string;
  severity: string;
  actionTaken: string | null;
}) =>
  i.status === "closed"
    ? "Already closed."
    : (i.actionTaken ?? "").trim().length < 10
      ? "Record the action taken before closing."
      : null;
// CBA033 / CBA034
export function evidenceRetentionDue(
  submittedAt: Date,
  retainMonths: number,
  now: Date,
  held: boolean,
) {
  const lim = new Date(now);
  lim.setUTCMonth(lim.getUTCMonth() - retainMonths);
  return !held && submittedAt.getTime() < lim.getTime();
}
export function retentionMonthsProblem(m: number) {
  return Number.isInteger(m) && m >= 36 && m <= 240
    ? null
    : "Competency evidence is kept 3 to 20 years.";
}
export function holdProblem(i: { reason: string; alreadyHeld: boolean }) {
  return (i.reason ?? "").trim().length < 10
    ? "Record why the hold is placed."
    : i.alreadyHeld
      ? "A hold is already in place."
      : null;
}
export function auditExportRequestProblem(i: {
  purpose: string;
  programmeId: string | null;
  evidenceIds: string[] | null;
}): string | null {
  if ((i.purpose ?? "").trim().length < 15) return "State the audit purpose.";
  if (!i.programmeId && !(i.evidenceIds && i.evidenceIds.length))
    return "Name a programme or specific evidence.";
  if (i.evidenceIds && i.evidenceIds.length > 500) return "Export at most 500 items at a time.";
  return null;
}
export function auditExportDecisionProblem(
  i: { status: string; requestedById: string },
  actorId: string,
  approve: boolean,
): string | null {
  if (i.status !== "requested") return "This request is already decided.";
  if (i.requestedById === actorId) return "A second person must approve an audit export.";
  void approve;
  return null;
}
export const exportUsable = (
  i: { status: string; expiresAt: Date | null; deliveredAt: Date | null },
  now: Date,
) =>
  i.status !== "approved"
    ? "This export is not approved."
    : i.deliveredAt
      ? "This export was already delivered."
      : !i.expiresAt || i.expiresAt.getTime() < now.getTime()
        ? "The approval has expired; request again."
        : null;
export const manifestChecksum = (rows: unknown[]) =>
  createHash("sha256").update(JSON.stringify(rows)).digest("hex");
// CBA014
export function progressSummary(
  elements: { id: string }[],
  rows: { elementId: string; status: string }[],
) {
  const by = new Map(rows.map((r) => [r.elementId, r.status]));
  const achieved = elements.filter((e) => by.get(e.id) === "achieved").length;
  const total = elements.length;
  const percent = total ? Math.round((achieved / total) * 100) : 0;
  return {
    total,
    achieved,
    inProgress: elements.filter((e) => by.get(e.id) === "in_progress").length,
    percent,
    state:
      total === 0
        ? "no_elements"
        : achieved === total
          ? "complete"
          : achieved === 0
            ? "not_started"
            : "partial",
  } as const;
}
export const progressProblem = (i: { status: string; hasEvidence: boolean }) =>
  !["not_started", "in_progress", "achieved"].includes(i.status)
    ? "Status is not_started, in_progress or achieved."
    : i.status === "achieved" && !i.hasEvidence
      ? "Link accepted evidence before marking an element achieved."
      : null;
