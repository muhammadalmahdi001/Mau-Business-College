// A25 (DASH027 / ANA014 / ANA015 / AI035) — one pure rule set for "at-risk learning alerts": missing work and inactivity.
// Pure functions only (no database imports) so the rules can be tested without Prisma.
//  * Missing work  = a PUBLISHED assignment whose due date (or the extended date a trainer approved for that student) has passed
//                    and the student has no hand-in. A saved draft is not a hand-in.
//  * Inactivity    = no login, no lesson completed and no lesson time logged for N days; N is the `risk.thresholds` setting.
//  * A learner who enrolled less than N days ago is never "inactive" yet (grace period), so a new intake is not flagged on day one.
//  * Scope: a trainer sees only the courses they lead or co-teach; oversight roles see every live course; nobody else sees any.
import { COURSE_REPORT_ROLES } from "./report-rules.js";

export const RISK_DEFAULTS = { inactiveDays: 12, missingWorkMin: 1 } as const;
export type RiskThresholds = { inactiveDays: number; missingWorkMin: number };

const DAY = 86_400_000;
const intIn = (v: unknown, lo: number, hi: number, fallback: number): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
};
/** Clamp whatever is stored/sent to safe limits: inactiveDays 3-90, missingWorkMin 1-10. Unknown or corrupt input falls back to defaults. */
export function clampThresholds(raw: unknown): RiskThresholds {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    inactiveDays: intIn(o.inactiveDays, 3, 90, RISK_DEFAULTS.inactiveDays),
    missingWorkMin: intIn(o.missingWorkMin, 1, 10, RISK_DEFAULTS.missingWorkMin),
  };
}

/** Roles that may open the at-risk list at all. Same list as the sensitive course reports (lib/report-rules.ts). */
export const mayViewRiskAlerts = (role: string): boolean =>
  (COURSE_REPORT_ROLES as readonly string[]).includes(role);

/** Which course ids this caller may see. Trainers: only the courses they teach. Oversight: every live course. Others: none. */
export function riskScopeCourseIds(
  role: string,
  taughtCourseIds: readonly string[],
  liveCourseIds: readonly string[],
): string[] {
  if (!mayViewRiskAlerts(role)) return [];
  if (role === "TRAINER") {
    const live = new Set(liveCourseIds);
    return taughtCourseIds.filter((id) => live.has(id));
  }
  return [...liveCourseIds];
}

export type Maybe<T> = T | null | undefined;
export function latestDate(...ds: Maybe<Date>[]): Date | null {
  let best: Date | null = null;
  for (const d of ds) if (d && (!best || d.getTime() > best.getTime())) best = d;
  return best;
}

export type InactivityResult = {
  inactive: boolean;
  daysInactive: number | null;
  lastActive: Date | null;
};
/** `lastActive` = latest of login / lesson completion / time log. `enrolledAt` gives new learners a grace period. */
export function inactivity(i: {
  lastActive: Date | null;
  enrolledAt: Date | null;
  now: Date;
  days: number;
}): InactivityResult {
  const since = i.lastActive ?? i.enrolledAt;
  if (!since) return { inactive: false, daysInactive: null, lastActive: i.lastActive };
  const idle = Math.floor((i.now.getTime() - since.getTime()) / DAY);
  return {
    inactive: idle >= i.days,
    daysInactive: i.lastActive ? idle : null,
    lastActive: i.lastActive,
  };
}

export type RiskAssignment = {
  id: string;
  title: string;
  dueAt: Date;
  releaseAt: Date | null;
  status: string;
};
export type MissingItem = { assignmentId: string; title: string; dueAt: Date; daysLate: number };
/** `handedIn` = assignment ids this student has a non-draft submission for. `extended` = approved extended due dates by assignment id. */
export function missingWork(i: {
  assignments: readonly RiskAssignment[];
  handedIn: ReadonlySet<string>;
  extended?: ReadonlyMap<string, Date>;
  now: Date;
}): MissingItem[] {
  const out: MissingItem[] = [];
  for (const a of i.assignments) {
    if (a.status !== "PUBLISHED") continue;
    if (a.releaseAt && a.releaseAt.getTime() > i.now.getTime()) continue; // not released yet
    if (i.handedIn.has(a.id)) continue;
    const due = i.extended?.get(a.id) ?? a.dueAt;
    if (due.getTime() >= i.now.getTime()) continue;
    out.push({
      assignmentId: a.id,
      title: a.title,
      dueAt: due,
      daysLate: Math.max(1, Math.floor((i.now.getTime() - due.getTime()) / DAY)),
    });
  }
  return out.sort((x, y) => x.dueAt.getTime() - y.dueAt.getTime());
}

export type RiskSignal = "missing_work" | "inactive";
export type RiskRow = {
  studentId: string;
  fullName: string;
  studentNumber: string | null;
  signals: RiskSignal[];
  missing: MissingItem[];
  daysInactive: number | null;
  lastActive: string | null;
  severity: "high" | "medium";
};

export function evaluateLearner(i: {
  student: {
    studentId: string;
    fullName: string;
    studentNumber: string | null;
    enrolledAt: Date | null;
  };
  lastActive: Date | null;
  assignments: readonly RiskAssignment[];
  handedIn: ReadonlySet<string>;
  extended?: ReadonlyMap<string, Date>;
  now: Date;
  t: RiskThresholds;
}): RiskRow | null {
  const missing = missingWork({
    assignments: i.assignments,
    handedIn: i.handedIn,
    extended: i.extended,
    now: i.now,
  });
  const idle = inactivity({
    lastActive: i.lastActive,
    enrolledAt: i.student.enrolledAt,
    now: i.now,
    days: i.t.inactiveDays,
  });
  const signals: RiskSignal[] = [];
  if (missing.length >= i.t.missingWorkMin) signals.push("missing_work");
  if (idle.inactive) signals.push("inactive");
  if (!signals.length) return null;
  return {
    studentId: i.student.studentId,
    fullName: i.student.fullName,
    studentNumber: i.student.studentNumber,
    signals,
    missing: signals.includes("missing_work") ? missing : [],
    daysInactive: idle.daysInactive,
    lastActive: idle.lastActive ? idle.lastActive.toISOString() : null,
    severity: signals.length === 2 ? "high" : "medium",
  };
}

/** Worst first: both signals, then most missing items, then longest idle; name as the stable tiebreak. */
export function sortRisk(rows: RiskRow[]): RiskRow[] {
  return [...rows].sort(
    (a, b) =>
      (a.severity === b.severity ? 0 : a.severity === "high" ? -1 : 1) ||
      b.missing.length - a.missing.length ||
      (b.daysInactive ?? 1e6) - (a.daysInactive ?? 1e6) ||
      a.fullName.localeCompare(b.fullName),
  );
}

export type RiskCounts = { learners: number; missingWork: number; inactive: number; both: number };
export function riskCounts(rows: readonly RiskRow[]): RiskCounts {
  return {
    learners: rows.length,
    missingWork: rows.filter((r) => r.signals.includes("missing_work")).length,
    inactive: rows.filter((r) => r.signals.includes("inactive")).length,
    both: rows.filter((r) => r.severity === "high").length,
  };
}

/** The notification a trainer gets for one course. Counts only: names stay behind the role-checked list, not in an inbox. */
export function alertMessage(
  courseTitle: string,
  c: RiskCounts,
  t: RiskThresholds,
): { title: string; body: string } | null {
  if (!c.learners) return null;
  const parts = [
    c.missingWork ? `${c.missingWork} with missing work` : "",
    c.inactive ? `${c.inactive} inactive for ${t.inactiveDays}+ days` : "",
  ]
    .filter(Boolean)
    .join(", ");
  return {
    title: `At-risk alert: ${courseTitle}`.slice(0, 120),
    body: `${c.learners} learner(s) need attention in ${courseTitle}: ${parts}. Open At-risk learners to see who.`,
  };
}
