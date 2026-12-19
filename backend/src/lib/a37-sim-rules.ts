// A37 SIM — pure rules for virtual-lab integration: lesson launch and return navigation, deadlines and extensions, session recovery, failure reporting, access audit, evidence export,
// lab registry (business + ICT) and integration alerts. No database or express imports; "now" is always passed in.
import { createHash, randomBytes } from "node:crypto";
const HOUR = 3_600_000,
  DAY = 86_400_000,
  MIN = 60_000;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/* ---- SIM029 return navigation ---- */
export const RETURN_PREFIXES = ["/student/", "/trainer/", "/lab/"];
export function returnPathProblem(p: string): string | null {
  if (!p || p.length > 300) return "The return address is missing or too long.";
  if (
    !p.startsWith("/") ||
    p.startsWith("//") ||
    p.includes("\\") ||
    /^\/[a-z]+:/i.test(p) ||
    p.includes("..") ||
    /[\u0000-\u001f]/.test(p)
  )
    return "The return address must be a page inside this portal.";
  return RETURN_PREFIXES.some((x) => p.startsWith(x))
    ? null
    : "The return address must be one of your portal pages.";
}
export const safeReturn = (p: string | null | undefined, fallback = "/student/dashboard") =>
  p && !returnPathProblem(p) ? p : fallback;
export const newState = () => randomBytes(24).toString("base64url");
export const LAUNCH_TTL_MIN = 15,
  RESUME_WINDOW_H = 12,
  LAUNCH_MAX_AGE_H = 24;
export type Launch = {
  status: string;
  issuedAt: Date;
  expiresAt: Date;
  returnedAt: Date | null;
  lastActivityAt: Date | null;
};
export const returnProblem = (l: Launch, now: Date) =>
  l.returnedAt
    ? "This lab visit was already closed."
    : l.status === "failed"
      ? null
      : now.getTime() - l.issuedAt.getTime() > LAUNCH_MAX_AGE_H * HOUR
        ? "This lab visit is too old to return to; open the lab again."
        : null;
export const returnDestination = (l: { returnPath: string }, status: string) => ({
  path: safeReturn(l.returnPath),
  banner:
    status === "completed"
      ? "Welcome back. Your lab work was submitted and is waiting for your trainer's review."
      : status === "failed"
        ? "The lab reported a problem. Your work may be saved — check below or report it."
        : "Welcome back from the lab.",
});

/* ---- SIM002 launch from a lesson ---- */
export type LaunchInput = {
  contentType: string;
  lessonPublished: boolean;
  enrolled: boolean;
  labEnabled: boolean;
  labConfigured: boolean;
  deadline: DeadlineState | null;
  openLaunches: number;
};
export function launchProblem(i: LaunchInput): string | null {
  if (i.contentType !== "lab") return "This lesson does not open a virtual lab.";
  if (!i.lessonPublished) return "This lesson is not published yet.";
  if (!i.enrolled) return "You need to be enrolled in this unit to open its lab.";
  if (!i.labEnabled) return "This lab is switched off at the moment.";
  if (!i.labConfigured)
    return "This lab has not been set up on the server yet. Tell the ICT office.";
  if (i.deadline?.state === "closed")
    return "The deadline for this lab task has passed. Ask your trainer for an extension.";
  if (i.deadline?.state === "not_open") return "This lab task is not open yet.";
  if (i.openLaunches >= 3)
    return "You already have three open lab visits. Finish or close one first.";
  return null;
}
export const activityRefProblem = (ref: string | null) =>
  !ref
    ? "The lesson has no lab activity set."
    : !/^[A-Za-z0-9/_:.-]{1,120}$/.test(ref) || ref.includes("..")
      ? "The lab activity reference is not valid."
      : null;

/* ---- SIM013 deadlines ---- */
export type Deadline = { opensAt: Date | null; dueAt: Date; lateUntil: Date | null };
export type DeadlineState = {
  state: "not_open" | "open" | "due_soon" | "late" | "closed";
  effectiveDue: Date;
  hoursLeft: number;
  extended: boolean;
};
export function deadlineState(d: Deadline, ext: Date | null, now: Date): DeadlineState {
  const due = ext && ext > d.dueAt ? ext : d.dueAt,
    lateEnd = d.lateUntil && d.lateUntil > due ? d.lateUntil : null,
    left = (due.getTime() - now.getTime()) / HOUR;
  const state =
    d.opensAt && now < d.opensAt
      ? "not_open"
      : now <= due
        ? left <= 48
          ? "due_soon"
          : "open"
        : lateEnd && now <= lateEnd
          ? "late"
          : "closed";
  return {
    state,
    effectiveDue: due,
    hoursLeft: Math.round(left * 10) / 10,
    extended: due !== d.dueAt,
  };
}
export function deadlineProblem(
  d: { opensAt: Date | null; dueAt: Date; lateUntil: Date | null; title: string },
  now: Date,
): string | null {
  if (d.title.trim().length < 3) return "Give the task a title.";
  if (d.dueAt <= now) return "The due date must be in the future.";
  if (d.opensAt && d.opensAt >= d.dueAt) return "The task must open before it is due.";
  if (d.lateUntil && d.lateUntil <= d.dueAt) return "The late window must end after the due date.";
  if (d.lateUntil && d.lateUntil.getTime() - d.dueAt.getTime() > 14 * DAY)
    return "A late window can last at most 14 days.";
  return null;
}
export const extensionProblem = (
  e: { currentDue: Date; newDue: Date; reason: string; existing: number },
  now: Date,
) =>
  e.reason.trim().length < 10
    ? "Give the reason for the extension."
    : e.newDue <= e.currentDue
      ? "The new due date must be later than the current one."
      : e.newDue.getTime() - e.currentDue.getTime() > 14 * DAY
        ? "An extension can add at most 14 days."
        : e.newDue <= now
          ? "The new due date must be in the future."
          : e.existing >= 2
            ? "A learner can have at most two extensions on one task."
            : null;
export const REMINDER_HOURS = [72, 24, 2];
/** Which reminder (hours before the deadline) is due now and not yet sent. */
export const reminderDue = (due: Date, now: Date, sent: number[]) => {
  const left = (due.getTime() - now.getTime()) / HOUR;
  return left > 0
    ? (REMINDER_HOURS.filter((h) => left <= h && !sent.includes(h)).sort((a, b) => a - b)[0] ??
        null)
    : null;
};

/* ---- SIM016 session recovery ---- */
export function recoverability(
  l: Launch,
  now: Date,
): { action: "resume" | "restart" | "closed"; reason: string } {
  if (l.returnedAt || l.status === "returned")
    return { action: "closed", reason: "This lab visit was finished." };
  const last = l.lastActivityAt ?? l.issuedAt,
    idleH = (now.getTime() - last.getTime()) / HOUR;
  if (now.getTime() - l.issuedAt.getTime() > LAUNCH_MAX_AGE_H * HOUR)
    return {
      action: "restart",
      reason:
        "The visit is more than a day old; open the lab again (your saved work is still in the lab).",
    };
  if (idleH > RESUME_WINDOW_H)
    return {
      action: "restart",
      reason: `No activity for ${Math.floor(idleH)} hours; open the lab again.`,
    };
  return { action: "resume", reason: "You can pick up where you stopped." };
}
export const staleLaunch = (l: Launch, now: Date) =>
  !l.returnedAt &&
  ["issued", "opened"].includes(l.status) &&
  now.getTime() - (l.lastActivityAt ?? l.issuedAt).getTime() > LAUNCH_MAX_AGE_H * HOUR;
export const resumeLink = (labUrl: string, activityRef: string, resumeRef: string | null) =>
  `${labUrl.replace(/\/$/, "")}/launch?activity=${encodeURIComponent(activityRef)}${resumeRef ? `&resume=${encodeURIComponent(resumeRef)}` : ""}`;

/* ---- SIM017 failure reporting ---- */
export const FAILURE_CATEGORIES = [
  "cannot_open",
  "stuck",
  "lost_work",
  "wrong_result",
  "slow",
  "other",
] as const;
export const failureProblem = (f: { category: string; description: string }) =>
  !(FAILURE_CATEGORIES as readonly string[]).includes(f.category)
    ? `Category must be one of ${FAILURE_CATEGORIES.join(", ")}.`
    : f.description.trim().length < 15
      ? "Describe what happened (at least 15 characters)."
      : f.description.length > 2000
        ? "Keep the description under 2000 characters."
        : null;
export const failurePriority = (c: string) =>
  c === "lost_work" || c === "wrong_result" ? "high" : c === "cannot_open" ? "high" : "normal";
export const FAILURE_TARGET_HOURS: Record<string, number> = { high: 24, normal: 72 };
export const failureOverdue = (
  f: { priority: string; status: string; createdAt: Date },
  now: Date,
) =>
  f.status !== "resolved" &&
  now.getTime() - f.createdAt.getTime() > (FAILURE_TARGET_HOURS[f.priority] ?? 72) * HOUR;
export const autoCategory = (code: string): string =>
  /timeout|slow/i.test(code)
    ? "slow"
    : /unreach|refused|dns|503|502|504|sso/i.test(code)
      ? "cannot_open"
      : /lost|save/i.test(code)
        ? "lost_work"
        : "other";
export const failureTransition = (from: string, to: string) =>
  (
    ({
      open: ["triaged", "resolved"],
      triaged: ["resolved", "open"],
      resolved: ["open"],
    }) as Record<string, string[]>
  )[from]?.includes(to)
    ? null
    : `A report that is ${from} cannot become ${to}.`;

/* ---- SIM020 access audit ---- */
export const ACCESS_ACTIONS = [
  "launch",
  "assertion",
  "return",
  "view_results",
  "view_report",
  "export_evidence",
  "resync",
  "approve_result",
  "view_failure",
] as const;
export type Access = {
  userId: string;
  role: string;
  action: string;
  studentId: string | null;
  at: Date;
};
export function suspiciousAccess(logs: Access[], now: Date) {
  const out: { userId: string; reason: string }[] = [],
    since = now.getTime() - DAY,
    by = new Map<string, Access[]>();
  for (const l of logs.filter((x) => x.at.getTime() > since))
    by.set(l.userId, [...(by.get(l.userId) ?? []), l]);
  for (const [u, ls] of by) {
    const students = new Set(
      ls
        .filter(
          (l) =>
            ["view_results", "export_evidence", "view_report"].includes(l.action) && l.studentId,
        )
        .map((l) => l.studentId),
    );
    if (students.size >= 25)
      out.push({
        userId: u,
        reason: `viewed or exported ${students.size} different learners' lab records in a day`,
      });
    if (ls.filter((l) => l.action === "export_evidence").length >= 10)
      out.push({ userId: u, reason: "ten or more evidence exports in a day" });
    if (ls.filter((l) => l.action === "launch").length >= 40)
      out.push({ userId: u, reason: "an unusually high number of lab launches" });
    if (
      ls.some(
        (l) =>
          l.role === "STUDENT" &&
          ["view_report", "export_evidence", "resync", "approve_result"].includes(l.action),
      )
    )
      out.push({ userId: u, reason: "a learner account used a staff-only lab action" });
  }
  return out;
}
export const accessFilterProblem = (f: { days: number }) =>
  !Number.isInteger(f.days) || f.days < 1 || f.days > 400 ? "Choose 1 to 400 days." : null;

/* ---- SIM009 evidence export ---- */
export type Evidence = {
  activities: { type: string; occurredAt: Date; summary: string | null }[];
  results: {
    id: string;
    outcome: string;
    status: string;
    decidedAt: Date;
    competencyCode: string | null;
    feedback: string | null;
    evidenceContentHash: string | null;
  }[];
};
export const evidenceDoc = (
  student: { name: string; number: string },
  unit: { code: string; title: string },
  e: Evidence,
  at: Date,
) => ({
  format: "measur-lab-evidence/1",
  generatedAt: at.toISOString(),
  student,
  unit,
  activities: [...e.activities]
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())
    .map((a) => ({ type: a.type, at: a.occurredAt.toISOString(), summary: a.summary })),
  results: [...e.results]
    .sort((a, b) => a.decidedAt.getTime() - b.decidedAt.getTime())
    .map((r) => ({
      id: r.id,
      outcome: r.outcome,
      status: r.status,
      decidedAt: r.decidedAt.toISOString(),
      competency: r.competencyCode,
      feedback: r.feedback,
      labHash: r.evidenceContentHash,
    })),
});
export const evidenceHash = (doc: object) => sha256(JSON.stringify(doc));
export const exportProblem = (e: {
  activities: number;
  results: number;
  actorRole: string;
  ownRecord: boolean;
  approvedOnly: boolean;
  pending: number;
}) =>
  e.activities + e.results === 0
    ? "There is no lab evidence for this learner and unit."
    : e.actorRole === "STUDENT" && !e.ownRecord
      ? "You can only export your own evidence."
      : e.actorRole === "STUDENT" && e.pending > 0
        ? "Some results are still waiting for review; export after they are approved."
        : null;
export const evidenceCsv = (doc: ReturnType<typeof evidenceDoc>) => {
  const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return (
    [
      "kind,at,type_or_outcome,detail",
      ...doc.activities.map((a) => ["activity", a.at, a.type, a.summary].map(q).join(",")),
      ...doc.results.map((r) =>
        [
          "result",
          r.decidedAt,
          `${r.outcome} (${r.status})`,
          `${r.competency ?? ""} ${r.feedback ?? ""}`.trim(),
        ]
          .map(q)
          .join(","),
      ),
    ].join("\n") + "\n"
  );
};

/* ---- SIM023 lab registry (business lab + ICT lab) ---- */
export const LAB_FAMILIES = ["business", "ict", "accounting", "other"] as const;
export const labProblem = (l: {
  code: string;
  name: string;
  family: string;
  baseUrlEnv: string;
  ssoSecretEnv: string;
}) =>
  !/^[a-z][a-z0-9-]{2,20}$/.test(l.code)
    ? "Code: lowercase letters, digits and hyphens, e.g. ict-lab."
    : l.name.trim().length < 3
      ? "Give the lab a name."
      : !(LAB_FAMILIES as readonly string[]).includes(l.family)
        ? `Family must be one of ${LAB_FAMILIES.join(", ")}.`
        : [l.baseUrlEnv, l.ssoSecretEnv].some((e) => !/^[A-Z][A-Z0-9_]{2,60}$/.test(e))
          ? "Name the environment variables (e.g. ICT_LAB_URL, ICT_LAB_SSO_SECRET), not their values."
          : null;
export const labReady = (
  l: { baseUrlEnv: string; ssoSecretEnv: string },
  env: Record<string, string | undefined>,
) => ({
  urlSet: /^https?:\/\//.test(env[l.baseUrlEnv] ?? ""),
  secretSet: (env[l.ssoSecretEnv] ?? "").length >= 16,
});
export const labUrlProblem = (url: string, production: boolean) =>
  !/^https?:\/\/[^\s/]+/.test(url)
    ? "The lab address must start with http:// or https://."
    : production && !/^https:\/\//.test(url)
      ? "In production the lab address must use https://."
      : /@/.test(url.split("/")[2] ?? "")
        ? "The lab address must not contain credentials."
        : null;

/* ---- SIM028 integration failure alerts ---- */
export type LabSignals = {
  webhookFailures1h: number;
  outboxPending: number;
  oldestOutboxMin: number;
  ssoFailures1h: number;
  labsDown: string[];
  staleLaunches: number;
  openFailuresOverdue: number;
  reconcileDrift: number;
};
export type LabAlert = {
  kind: string;
  severity: "medium" | "high" | "critical";
  key: string;
  detail: string;
};
export function labAlerts(s: LabSignals, window: string): LabAlert[] {
  const a: LabAlert[] = [];
  if (s.webhookFailures1h >= 5)
    a.push({
      kind: "webhook_failures",
      severity: s.webhookFailures1h >= 25 ? "critical" : "high",
      key: `wh:${window}`,
      detail: `${s.webhookFailures1h} lab webhooks rejected in the last hour (bad signature or bad payload)`,
    });
  if (s.outboxPending >= 50 || s.oldestOutboxMin >= 30)
    a.push({
      kind: "outbox_backlog",
      severity: s.oldestOutboxMin >= 120 ? "critical" : "high",
      key: `ob:${window}`,
      detail: `${s.outboxPending} events waiting to reach the lab; oldest ${s.oldestOutboxMin} minutes`,
    });
  if (s.ssoFailures1h >= 10)
    a.push({
      kind: "sso_failures",
      severity: "high",
      key: `sso:${window}`,
      detail: `${s.ssoFailures1h} lab launches failed in the last hour`,
    });
  for (const l of s.labsDown)
    a.push({
      kind: "lab_unreachable",
      severity: "critical",
      key: `down:${l}:${window}`,
      detail: `The ${l} lab did not answer its health check`,
    });
  if (s.staleLaunches >= 20)
    a.push({
      kind: "stale_launches",
      severity: "medium",
      key: `stale:${window}`,
      detail: `${s.staleLaunches} lab visits were opened but never closed`,
    });
  if (s.openFailuresOverdue >= 1)
    a.push({
      kind: "failure_reports_overdue",
      severity: "medium",
      key: `fr:${window}`,
      detail: `${s.openFailuresOverdue} learner problem report(s) are past their response target`,
    });
  if (s.reconcileDrift >= 1)
    a.push({
      kind: "reconcile_drift",
      severity: "high",
      key: `drift:${window}`,
      detail: `${s.reconcileDrift} record(s) differ between the portal and the lab`,
    });
  return a;
}
export const alertWindow = (now: Date, minutes = 30) =>
  String(Math.floor(now.getTime() / (minutes * MIN)));
