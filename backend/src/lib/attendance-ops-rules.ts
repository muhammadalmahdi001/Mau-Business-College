// A32 ATT003-005,008,010,012,013,020-024 — pure attendance operations rules (no prisma import).
import {
  ATTENDANCE_STATUSES,
  attendanceRate,
  sessionDay,
  type StoredRecord,
} from "./attendance-rules.js";
const DAY = 86_400_000;

// ATT012 — thresholds as policy
export type AttendancePolicy = {
  lowPercent: number;
  criticalPercent: number;
  warnEnabled: boolean;
  warnCooldownDays: number;
  examMinPercent: number;
  certificateMinPercent: number;
  correctionWindowDays: number;
};
export const DEFAULT_ATTENDANCE_POLICY: AttendancePolicy = {
  lowPercent: 75,
  criticalPercent: 60,
  warnEnabled: true,
  warnCooldownDays: 14,
  examMinPercent: 0,
  certificateMinPercent: 0,
  correctionWindowDays: 14,
};
export function normaliseAttendancePolicy(raw: unknown): AttendancePolicy {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const n = (k: keyof AttendancePolicy, lo: number, hi: number) =>
    typeof o[k] === "number" && Number.isFinite(o[k] as number)
      ? Math.min(hi, Math.max(lo, Math.round(o[k] as number)))
      : (DEFAULT_ATTENDANCE_POLICY[k] as number);
  const p: AttendancePolicy = {
    lowPercent: n("lowPercent", 10, 100),
    criticalPercent: n("criticalPercent", 0, 99),
    warnEnabled: typeof o.warnEnabled === "boolean" ? o.warnEnabled : true,
    warnCooldownDays: n("warnCooldownDays", 1, 90),
    examMinPercent: n("examMinPercent", 0, 100),
    certificateMinPercent: n("certificateMinPercent", 0, 100),
    correctionWindowDays: n("correctionWindowDays", 1, 90),
  };
  if (p.criticalPercent >= p.lowPercent) p.criticalPercent = Math.max(0, p.lowPercent - 1); // the red line must sit under the amber line
  return p;
}
export const bandFor = (
  rate: number | null,
  p: AttendancePolicy,
): "ok" | "warn" | "critical" | null =>
  rate === null
    ? null
    : rate >= p.lowPercent
      ? "ok"
      : rate >= p.criticalPercent
        ? "warn"
        : "critical";

// ATT013 — warnings
export function warningDue(i: {
  rate: number | null;
  counted: number;
  lastWarning: { level: string; createdAt: Date } | null;
  policy: AttendancePolicy;
  now: Date;
}): "low" | "critical" | null {
  if (!i.policy.warnEnabled || i.rate === null || i.counted < 3) return null;
  const band = bandFor(i.rate, i.policy);
  if (band === "ok" || band === null) return null;
  const level = band === "critical" ? "critical" : "low";
  const l = i.lastWarning;
  if (!l) return level;
  if (level === "critical" && l.level === "low") return level; // escalation always goes out
  return i.now.getTime() - l.createdAt.getTime() >= i.policy.warnCooldownDays * DAY ? level : null;
}
export function warningText(
  level: "low" | "critical",
  percent: number,
  course: string,
): { title: string; body: string } {
  return level === "critical"
    ? {
        title: "Your attendance is critically low",
        body: `Your attendance in ${course} is ${percent}%. Please see your trainer or the registry as soon as possible so your place on the course is not at risk.`,
      }
    : {
        title: "Your attendance is low",
        body: `Your attendance in ${course} is ${percent}%. Attending the next sessions will bring it back up.`,
      };
}

// ATT004/005 — corrections
export function correctionProblem(
  i: { toStatus: string; reason: string; sessionDate: Date; hadRecord: boolean },
  p: AttendancePolicy,
  now: Date,
): string | null {
  if (!(ATTENDANCE_STATUSES as readonly string[]).includes(i.toStatus))
    return "Pick the correct status.";
  if ((i.reason ?? "").trim().length < 10) return "Explain what was wrong (at least a sentence).";
  if (i.sessionDate.getTime() > now.getTime()) return "That session has not happened yet.";
  if (now.getTime() - i.sessionDate.getTime() > p.correctionWindowDays * DAY)
    return `Corrections must be asked for within ${p.correctionWindowDays} days of the session.`;
  return null;
}
export function correctionDecisionProblem(
  r: { status: string; requestedById: string; fromStatus: string | null; toStatus: string },
  approverId: string,
  approve: boolean,
  note: string | null | undefined,
): string | null {
  if (r.status !== "pending") return "This request has already been decided.";
  if (r.requestedById === approverId) return "A different person must decide a request you raised.";
  if (!approve && !(note ?? "").trim()) return "Say why it was refused.";
  if (approve && r.fromStatus === r.toStatus) return "The record already has that status.";
  return null;
}

// ATT003 — import
export type AttRow = {
  line: number;
  studentNumber: string;
  status: string;
  minutesLate: number | null;
  note: string | null;
};
export function parseAttendanceCsv(text: string): { rows: AttRow[]; problem: string | null } {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "");
  if (lines.length < 2)
    return { rows: [], problem: "The file needs a header row and at least one student." };
  const cut = (l: string) => l.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
  const head = cut(lines[0]).map((h) => h.toLowerCase());
  const iN = head.findIndex((h) =>
    ["student number", "studentnumber", "student_number"].includes(h),
  );
  const iS = head.findIndex((h) => h === "status");
  const iM = head.findIndex((h) => ["minutes late", "minuteslate", "minutes_late"].includes(h));
  const iT = head.findIndex((h) => ["note", "notes"].includes(h));
  if (iN < 0 || iS < 0)
    return { rows: [], problem: "The first row must have 'student number' and 'status' columns." };
  if (lines.length - 1 > 500) return { rows: [], problem: "At most 500 rows per import." };
  return {
    rows: lines.slice(1).map((l, n) => {
      const c = cut(l);
      const m = iM >= 0 && c[iM] !== "" ? Number(c[iM]) : null;
      return {
        line: n + 2,
        studentNumber: c[iN] ?? "",
        status: (c[iS] ?? "").toUpperCase(),
        minutesLate: m !== null && Number.isFinite(m) ? m : null,
        note: iT >= 0 ? c[iT] || null : null,
      };
    }),
    problem: null,
  };
}
export function validateAttendanceRows(
  rows: AttRow[],
  enrolled: Set<string>,
  sessionDate: Date,
  now = new Date(),
): { ok: AttRow[]; errors: { line: number; studentNumber: string; message: string }[] } {
  const ok: AttRow[] = [],
    errors: { line: number; studentNumber: string; message: string }[] = [],
    seen = new Set<string>();
  if (sessionDay(sessionDate).getTime() > now.getTime())
    return {
      ok,
      errors: rows.map((r) => ({
        line: r.line,
        studentNumber: r.studentNumber,
        message: "The session date is in the future.",
      })),
    };
  for (const r of rows) {
    const e = (message: string) =>
      errors.push({ line: r.line, studentNumber: r.studentNumber, message });
    if (!r.studentNumber) {
      e("Student number is missing.");
      continue;
    }
    if (seen.has(r.studentNumber)) {
      e("This student appears more than once.");
      continue;
    }
    seen.add(r.studentNumber);
    if (!enrolled.has(r.studentNumber)) {
      e("This student is not on the class list.");
      continue;
    }
    if (!(ATTENDANCE_STATUSES as readonly string[]).includes(r.status)) {
      e(`"${r.status}" is not a status (present, late, absent, excused).`);
      continue;
    }
    if (
      r.status === "LATE" &&
      (r.minutesLate === null || r.minutesLate < 1 || r.minutesLate > 240)
    ) {
      e("Late needs minutes late between 1 and 240.");
      continue;
    }
    ok.push(r);
  }
  return { ok, errors };
}
export const attendanceImportProblem = (
  b: { status: string; okCount: number; errorCount: number },
  allowPartial: boolean,
): string | null =>
  b.status !== "preview"
    ? "This import has already been applied."
    : b.okCount === 0
      ? "No valid rows to import."
      : b.errorCount > 0 && !allowPartial
        ? "Some rows have errors. Fix the file or import only the valid rows."
        : null;

// ATT008 — excused absences
export const EXCUSE_REASONS = [
  "medical",
  "bereavement",
  "official_duty",
  "religious",
  "other",
] as const;
export function excuseProblem(
  i: { reasonCode: string; evidenceNote: string; fromDate: Date; toDate: Date },
  now = new Date(),
): string | null {
  if (!(EXCUSE_REASONS as readonly string[]).includes(i.reasonCode)) return "Pick the reason.";
  if ((i.evidenceNote ?? "").trim().length < 10)
    return "Describe the circumstances and what evidence there is.";
  if (i.toDate.getTime() < i.fromDate.getTime()) return "The end date is before the start date.";
  if ((i.toDate.getTime() - i.fromDate.getTime()) / DAY > 60)
    return "An excuse covers at most 60 days; send a second request for longer.";
  if (now.getTime() - i.toDate.getTime() > 30 * DAY)
    return "Excuses must be sent within 30 days of the last day missed.";
  return null;
}
export function excuseDecisionProblem(
  r: { status: string; studentId: string },
  approverStudentId: string | null,
  approverId: string,
  requestedById: string,
  approve: boolean,
  note: string | null | undefined,
): string | null {
  if (r.status !== "pending") return "This request has already been decided.";
  if (requestedById === approverId) return "A different person must decide a request you raised.";
  if (approverStudentId && approverStudentId === r.studentId)
    return "You cannot decide your own request.";
  if (!approve && !(note ?? "").trim()) return "Say why it was refused.";
  return null;
}
export const excuseCovers = (e: { fromDate: Date; toDate: Date; status: string }, day: Date) =>
  e.status === "approved" &&
  sessionDay(day).getTime() >= sessionDay(e.fromDate).getTime() &&
  sessionDay(day).getTime() <= sessionDay(e.toDate).getTime();

// ATT010 — change history
export function changeEntries(
  before: Map<string, string>,
  after: { studentId: string; status: string }[],
): { studentId: string; fromStatus: string | null; toStatus: string }[] {
  return after
    .filter((a) => before.get(a.studentId) !== a.status)
    .map((a) => ({
      studentId: a.studentId,
      fromStatus: before.get(a.studentId) ?? null,
      toStatus: a.status,
    }));
}

// ATT020 — privacy
const STAFF_ROLES = [
  "TRAINER",
  "SUPER_ADMIN",
  "PRINCIPAL",
  "REGISTRAR",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "QA_OFFICER",
  "AUDITOR",
  "EXAMINATION_OFFICER",
];
export function attendanceViewAllowed(
  v: { role: string; userId: string; teachesCourse: boolean },
  subject: { userId: string | null } | null,
): { allowed: boolean; scope: "own" | "course" | "institution" | "none" } {
  if (subject && subject.userId && subject.userId === v.userId)
    return { allowed: true, scope: "own" };
  if (["TRAINER", "PROGRAMME_COORDINATOR"].includes(v.role))
    return v.teachesCourse ? { allowed: true, scope: "course" } : { allowed: false, scope: "none" };
  if (STAFF_ROLES.includes(v.role)) return { allowed: true, scope: "institution" };
  return { allowed: false, scope: "none" };
}
export const classmateView = (rows: { studentId: string }[], ownStudentId: string) =>
  rows.filter((r) => r.studentId === ownStudentId);

// ATT021/022 — session kinds
export const SESSION_KINDS = [
  "lecture",
  "practical",
  "assessment",
  "workplace",
  "field_trip",
] as const;
export function sessionTagProblem(i: {
  kind: string;
  assessmentId?: string | null;
  title?: string | null;
}): string | null {
  if (!(SESSION_KINDS as readonly string[]).includes(i.kind)) return "Pick the kind of session.";
  if (i.kind === "assessment" && !i.assessmentId)
    return "Choose the assessment for an assessment session.";
  if (i.kind !== "assessment" && i.assessmentId)
    return "Only assessment sessions link to an assessment.";
  if (i.title && i.title.length > 120) return "Keep the title under 120 characters.";
  return null;
}
/** Attendance from an exam: those who started the paper attended (late if they began after the grace period); the rest of the class list is absent. */
export function attendanceFromExam(
  roster: { studentId: string; userId: string }[],
  sessions: { studentUserId: string; startedAt: Date }[],
  scheduledAt: Date | null,
  graceMinutes: number,
): { studentId: string; status: "PRESENT" | "LATE" | "ABSENT"; minutesLate: number | null }[] {
  const first = new Map<string, Date>();
  for (const s of sessions) {
    const c = first.get(s.studentUserId);
    if (!c || s.startedAt < c) first.set(s.studentUserId, s.startedAt);
  }
  return roster.map((r) => {
    const at = first.get(r.userId);
    if (!at) return { studentId: r.studentId, status: "ABSENT" as const, minutesLate: null };
    const late = scheduledAt ? Math.round((at.getTime() - scheduledAt.getTime()) / 60_000) : 0;
    return late > graceMinutes
      ? { studentId: r.studentId, status: "LATE" as const, minutesLate: late }
      : { studentId: r.studentId, status: "PRESENT" as const, minutesLate: null };
  });
}

// ATT023 — policy integration
export function attendanceGate(
  rows: StoredRecord[],
  minPercent: number,
): { allowed: boolean; rate: number | null; message: string | null } {
  if (minPercent <= 0) return { allowed: true, rate: null, message: null };
  const r = attendanceRate(rows);
  if (r.rate === null) return { allowed: true, rate: null, message: null };
  return r.rate >= minPercent
    ? { allowed: true, rate: r.rate, message: null }
    : {
        allowed: false,
        rate: r.rate,
        message: `Your attendance is ${r.rate}% and this requires at least ${minPercent}%. Please contact the registry.`,
      };
}

// ATT024 — participation
export const PARTICIPATION_KINDS = [
  "question",
  "discussion",
  "hand_raise",
  "group_work",
  "lab_work",
  "presentation",
] as const;
export function participationProblem(i: {
  kind: string;
  points: number;
  note?: string | null;
}): string | null {
  if (!(PARTICIPATION_KINDS as readonly string[]).includes(i.kind))
    return "Pick the kind of participation.";
  if (!Number.isInteger(i.points) || i.points < 1 || i.points > 5)
    return "Points are whole numbers from 1 to 5.";
  if (i.note && i.note.length > 300) return "Keep the note under 300 characters.";
  return null;
}
export function participationSummary(
  events: { studentId: string; kind: string; points: number }[],
) {
  const m = new Map<
    string,
    { studentId: string; events: number; points: number; kinds: Record<string, number> }
  >();
  for (const e of events) {
    const x = m.get(e.studentId) ?? { studentId: e.studentId, events: 0, points: 0, kinds: {} };
    x.events++;
    x.points += e.points;
    x.kinds[e.kind] = (x.kinds[e.kind] ?? 0) + 1;
    m.set(e.studentId, x);
  }
  return [...m.values()].sort(
    (a, b) => b.points - a.points || a.studentId.localeCompare(b.studentId),
  );
}
