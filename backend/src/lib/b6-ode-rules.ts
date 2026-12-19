// B6 TVC-029 ODeL technology-service incident log: clocks by severity, availability, evidence for the regulator. Pure.
import { DAY } from "./b6-util.js";
export const SERVICES = [
  { id: "lms", label: "Learning platform" },
  { id: "video", label: "Live classes and video" },
  { id: "portal", label: "Student portal" },
  { id: "email", label: "Email" },
  { id: "sms", label: "SMS" },
  { id: "payments", label: "Payments" },
  { id: "proctoring", label: "Proctoring" },
  { id: "network", label: "Network and internet" },
] as const;
export const SEVERITIES = [
  { id: "minor", label: "Minor", resolveHours: 72 },
  { id: "major", label: "Major", resolveHours: 24 },
  { id: "critical", label: "Critical", resolveHours: 4 },
] as const;
export const HOUR = 3_600_000;
export const resolveHours = (sev: string) =>
  SEVERITIES.find((s) => s.id === sev)?.resolveHours ?? 72;
export function openProblem(
  d: {
    service: string;
    severity: string;
    startedAt: Date;
    impact: string;
    learnersAffected: number;
  },
  now: Date,
): string | null {
  if (!SERVICES.some((s) => s.id === d.service)) return "Choose the service that failed.";
  if (!SEVERITIES.some((s) => s.id === d.severity)) return "Choose a severity.";
  if (d.startedAt.getTime() > now.getTime() + HOUR) return "The start time is in the future.";
  if (now.getTime() - d.startedAt.getTime() > 60 * DAY)
    return "That is more than 60 days ago. Record it with the evidence the regulator needs instead.";
  if (d.impact.trim().length < 20)
    return "Describe what learners and staff could not do (20 characters or more).";
  if (
    !Number.isInteger(d.learnersAffected) ||
    d.learnersAffected < 0 ||
    d.learnersAffected > 100000
  )
    return "Enter how many learners were affected (0 if unknown).";
  return null;
}
export const downtimeHours = (start: Date, end: Date | null, now: Date) =>
  Math.max(0, ((end ?? now).getTime() - start.getTime()) / HOUR);
export function sla(sev: string, start: Date, end: Date | null, now: Date) {
  const used = downtimeHours(start, end, now),
    limit = resolveHours(sev);
  return {
    hours: Math.round(used * 10) / 10,
    limit,
    breached: used > limit,
    left: end ? 0 : Math.round((limit - used) * 10) / 10,
  };
}
export function mitigateProblem(note: string) {
  return note.trim().length < 15
    ? "Say what was done to restore service (15 characters or more)."
    : null;
}
export function resolveProblem(i: {
  status: string;
  severity: string;
  startedAt: Date;
  resolvedAt: Date;
  rootCause: string;
  mitigation: string;
  assessmentAffected: boolean;
  assessmentNote: string;
}): string | null {
  if (i.status === "resolved") return "This incident is already resolved.";
  if (i.resolvedAt.getTime() <= i.startedAt.getTime()) return "Resolution must be after the start.";
  if (i.resolvedAt.getTime() > Date.now() + HOUR) return "The resolution time is in the future.";
  if (i.mitigation.trim().length < 15)
    return "Say what restored the service (15 characters or more).";
  if (i.severity !== "minor" && i.rootCause.trim().length < 30)
    return "Major and critical incidents need a root cause (30 characters or more).";
  if (i.assessmentAffected && i.assessmentNote.trim().length < 20)
    return "An assessment was affected. Say what was done for the learners (20 characters or more).";
  return null;
}
/** Availability of a service over a window, counting overlapping downtime only once. */
export function availability(
  incidents: { service: string; startedAt: Date; resolvedAt: Date | null }[],
  from: Date,
  to: Date,
  service: string,
  now: Date,
): number {
  const win = to.getTime() - from.getTime();
  if (win <= 0) return 100;
  const spans = incidents
    .filter((i) => i.service === service)
    .map(
      (i) =>
        [
          Math.max(from.getTime(), i.startedAt.getTime()),
          Math.min(to.getTime(), (i.resolvedAt ?? now).getTime()),
        ] as const,
    )
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  let down = 0,
    cur: [number, number] | null = null;
  for (const [a, b] of spans) {
    if (!cur) cur = [a, b];
    else if (a <= cur[1]) cur[1] = Math.max(cur[1], b);
    else {
      down += cur[1] - cur[0];
      cur = [a, b];
    }
  }
  if (cur) down += cur[1] - cur[0];
  return Math.round((1 - down / win) * 10000) / 100;
}
export const TARGET_AVAILABILITY = 99;
export const stateOf = (status: string, sev: string, start: Date, end: Date | null, now: Date) =>
  status === "resolved" ? "resolved" : sla(sev, start, end, now).breached ? "breached" : status;
