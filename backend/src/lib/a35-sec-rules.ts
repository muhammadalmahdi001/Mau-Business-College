// A35 SEC — pure rules: audit-log hash chain, incident state machine and breach deadline, vulnerability SLA and risk acceptance, resilience-test verdicts. No database here.
import { createHash } from "node:crypto";

export const DAY = 86_400_000;
// ---- SEC026 audit-log tamper resistance
export type AuditRow = {
  id: string;
  userId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata: unknown;
  createdAt: Date;
};
const stable = (v: unknown): string =>
  v === null || typeof v !== "object"
    ? JSON.stringify(v ?? null)
    : Array.isArray(v)
      ? `[${v.map(stable).join(",")}]`
      : `{${Object.keys(v as object)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
          .join(",")}}`;
export const canonicalRow = (r: AuditRow) =>
  [
    r.id,
    r.userId ?? "",
    r.action,
    r.entityType,
    r.entityId,
    stable(r.metadata),
    r.createdAt.toISOString(),
  ].join("|");
export const GENESIS = "0".repeat(64);
export function sealHash(prevHash: string, rows: AuditRow[]): string {
  const h = createHash("sha256").update(prevHash);
  for (const r of rows) h.update("\n" + canonicalRow(r));
  return h.digest("hex");
}
export const orderRows = (rows: AuditRow[]) =>
  [...rows].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
  );
export type SealRow = { seq: number; count: number; prevHash: string; hash: string };
export type Verdict = { seq: number; ok: boolean; problem: string | null };
/** `fresh` is what the database holds now for each sealed block. */
export function verifyChain(
  seals: SealRow[],
  fresh: Map<number, AuditRow[]>,
  anchor = GENESIS,
): { ok: boolean; verdicts: Verdict[]; firstBroken: number | null } {
  const verdicts: Verdict[] = [];
  let prev = anchor;
  let broken: number | null = null;
  for (const s of [...seals].sort((a, b) => a.seq - b.seq)) {
    const rows = orderRows(fresh.get(s.seq) ?? []);
    let problem: string | null = null;
    if (s.prevHash !== prev) problem = "The chain is broken: a seal was removed or replaced.";
    else if (rows.length < s.count)
      problem = `${s.count - rows.length} audit entr${s.count - rows.length === 1 ? "y was" : "ies were"} deleted.`;
    else if (rows.length > s.count)
      problem = `${rows.length - s.count} audit entr${rows.length - s.count === 1 ? "y was" : "ies were"} added into a sealed period.`;
    else if (sealHash(s.prevHash, rows) !== s.hash) problem = "An audit entry was changed.";
    verdicts.push({ seq: s.seq, ok: !problem, problem });
    if (problem && broken === null) broken = s.seq;
    prev = s.hash;
  }
  return { ok: broken === null, verdicts, firstBroken: broken };
}
export const SEAL_SETTLE_MS = 60_000;
// ---- SEC028/029 incidents
export const SEVERITIES = ["low", "medium", "high", "critical"] as const;
export const CATEGORIES = [
  "unauthorised_access",
  "data_exposure",
  "malware",
  "phishing",
  "account_compromise",
  "denial_of_service",
  "lost_device",
  "misconfiguration",
  "insider",
  "other",
] as const;
export const INCIDENT_STATES = [
  "reported",
  "triaged",
  "contained",
  "eradicated",
  "recovered",
  "closed",
] as const;
const NEXT: Record<string, string[]> = {
  reported: ["triaged", "closed"],
  triaged: ["contained", "closed"],
  contained: ["eradicated", "recovered"],
  eradicated: ["recovered"],
  recovered: ["closed"],
  closed: [],
};
export function incidentProblem(i: {
  title: string;
  description: string;
  category: string;
  severity: string;
}): string | null {
  if (i.title.trim().length < 5) return "Give the incident a short title (at least 5 characters).";
  if (i.description.trim().length < 20) return "Describe what happened (at least 20 characters).";
  if (!(CATEGORIES as readonly string[]).includes(i.category))
    return `Choose a category: ${CATEGORIES.join(", ")}.`;
  if (!(SEVERITIES as readonly string[]).includes(i.severity))
    return `Choose a severity: ${SEVERITIES.join(", ")}.`;
  return null;
}
export function transitionProblem(
  from: string,
  to: string,
  ctx: {
    note: string;
    hasAssignee: boolean;
    lessons?: string | null;
    rootCause?: string | null;
    personalData: boolean;
    regulatorNotified: boolean;
  },
): string | null {
  if (!(NEXT[from] ?? []).includes(to))
    return from === "closed"
      ? "A closed incident can't be reopened. Report a new one and link it."
      : `An incident that is ${from} can move to: ${NEXT[from]?.join(", ") || "nothing"}.`;
  if (ctx.note.trim().length < 10) return "Say what was done (at least 10 characters).";
  if (to === "triaged" && !ctx.hasAssignee) return "Assign someone before triage.";
  if (
    to === "closed" &&
    from !== "reported" &&
    (!ctx.rootCause ||
      ctx.rootCause.trim().length < 10 ||
      !ctx.lessons ||
      ctx.lessons.trim().length < 10)
  )
    return "Record the root cause and what was learnt before closing.";
  if (to === "closed" && ctx.personalData && !ctx.regulatorNotified && from !== "reported")
    return "Personal data was involved: record that the regulator was told (or why not) before closing.";
  return null;
}
export const BREACH_NOTIFY_HOURS = 72;
export const notifyBy = (detectedAt: Date, personalData: boolean) =>
  personalData ? new Date(detectedAt.getTime() + BREACH_NOTIFY_HOURS * 3_600_000) : null;
export const RESPONSE_SLA_HOURS: Record<string, number> = {
  critical: 1,
  high: 4,
  medium: 24,
  low: 72,
};
export const incidentOverdue = (sev: string, status: string, createdAt: Date, now: Date) =>
  status === "reported" &&
  now.getTime() - createdAt.getTime() > (RESPONSE_SLA_HOURS[sev] ?? 72) * 3_600_000;
export const incidentRef = (n: number, now: Date) =>
  `INC-${now.getUTCFullYear()}-${String(n).padStart(4, "0")}`;
// ---- SEC030 vulnerabilities
export const VULN_SOURCES = [
  "manual",
  "dependency",
  "sast",
  "dast",
  "pentest",
  "vendor",
  "report",
] as const;
export const VULN_STATES = ["open", "in_progress", "fixed", "accepted", "false_positive"] as const;
export const FIX_DAYS: Record<string, number> = { critical: 7, high: 30, medium: 90, low: 180 };
export const severityFromCvss = (c: number) =>
  c >= 9 ? "critical" : c >= 7 ? "high" : c >= 4 ? "medium" : "low";
export const dueDate = (sev: string, from: Date) =>
  new Date(from.getTime() + (FIX_DAYS[sev] ?? 180) * DAY);
export function vulnProblem(v: {
  title: string;
  component: string;
  severity?: string;
  cvss?: number | null;
  source: string;
}): string | null {
  if (v.title.trim().length < 5) return "Give the vulnerability a title.";
  if (!v.component.trim()) return "Say which component is affected.";
  if (!(VULN_SOURCES as readonly string[]).includes(v.source))
    return `Source must be one of: ${VULN_SOURCES.join(", ")}.`;
  if (v.cvss != null && (v.cvss < 0 || v.cvss > 10)) return "A CVSS score is between 0 and 10.";
  if (!v.severity && v.cvss == null) return "Give a severity or a CVSS score.";
  if (v.severity && !(SEVERITIES as readonly string[]).includes(v.severity))
    return "Severity must be low, medium, high or critical.";
  return null;
}
export function acceptanceProblem(
  sev: string,
  reason: string,
  until: Date,
  now: Date,
  approverIsOwner: boolean,
): string | null {
  if (reason.trim().length < 20)
    return "Explain why the risk is accepted (at least 20 characters).";
  if (until.getTime() <= now.getTime())
    return "Choose a date in the future to review the acceptance.";
  if (
    (until.getTime() - now.getTime()) / DAY >
    (sev === "critical" ? 30 : sev === "high" ? 90 : 365)
  )
    return `A ${sev} risk can be accepted for ${sev === "critical" ? 30 : sev === "high" ? 90 : 365} days at most.`;
  return approverIsOwner ? "The person who owns the fix can't also accept the risk." : null;
}
export const vulnOverdue = (
  v: { status: string; dueAt: Date; acceptedUntil: Date | null },
  now: Date,
) =>
  v.status === "open" || v.status === "in_progress"
    ? v.dueAt.getTime() < now.getTime()
    : v.status === "accepted" && !!v.acceptedUntil && v.acceptedUntil.getTime() < now.getTime();
// ---- SEC036/037 resilience tests
export const TEST_KINDS = ["restore", "disaster_recovery"] as const;
export const TEST_INTERVAL_DAYS: Record<string, number> = { restore: 90, disaster_recovery: 180 };
export function testPlanProblem(
  kind: string,
  scope: string,
  target: number,
  scheduledFor: Date,
  now: Date,
): string | null {
  if (!(TEST_KINDS as readonly string[]).includes(kind))
    return "Choose restore or disaster_recovery.";
  if (scope.trim().length < 5) return "Say what is being tested.";
  if (!Number.isInteger(target) || target < 1 || target > 10080)
    return "The target time is 1 to 10080 minutes.";
  return scheduledFor.getTime() < now.getTime() - DAY
    ? "Schedule the test for today or later."
    : null;
}
export function verdict(
  kind: string,
  r: {
    targetMinutes: number;
    actualMinutes: number;
    dataLossTarget?: number | null;
    dataLossActual?: number | null;
    checksumVerified?: boolean | null;
  },
): { result: "pass" | "partial" | "fail"; reasons: string[] } {
  const reasons: string[] = [];
  if (r.actualMinutes > r.targetMinutes)
    reasons.push(`Took ${r.actualMinutes} minutes against a target of ${r.targetMinutes}.`);
  if (r.dataLossTarget != null && r.dataLossActual != null && r.dataLossActual > r.dataLossTarget)
    reasons.push(
      `Lost ${r.dataLossActual} minutes of data against a limit of ${r.dataLossTarget}.`,
    );
  if (kind === "restore" && r.checksumVerified === false)
    return {
      result: "fail",
      reasons: [...reasons, "The restored data didn't match its checksum."],
    };
  if (kind === "restore" && r.checksumVerified == null)
    reasons.push("Checksum comparison wasn't recorded.");
  const timeOver = r.actualMinutes > r.targetMinutes * 2;
  return {
    result:
      timeOver ||
      (r.dataLossActual != null &&
        r.dataLossTarget != null &&
        r.dataLossActual > r.dataLossTarget * 2)
        ? "fail"
        : reasons.length
          ? "partial"
          : "pass",
    reasons,
  };
}
export const nextDue = (kind: string, performedAt: Date, result: string) =>
  new Date(performedAt.getTime() + (result === "pass" ? TEST_INTERVAL_DAYS[kind] : 30) * DAY);
export const testOverdue = (lastPassAt: Date | null, kind: string, now: Date) =>
  !lastPassAt || now.getTime() - lastPassAt.getTime() > TEST_INTERVAL_DAYS[kind] * DAY;
