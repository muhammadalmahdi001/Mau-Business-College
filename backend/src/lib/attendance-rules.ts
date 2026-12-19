// A11 TRN025 — attendance rules (pure).
// Faults fixed: a withdrawn student could be marked; the same student listed twice made two concurrent upserts race on
// the unique key (500); a time other than midnight created a second "session" for the same day; future days could be
// marked; any size of list was accepted.
//
// A14 (ATT001/002/006/007/011/014-017/025) — attendance now has four statuses (present, late, absent, excused) instead
// of a bare boolean, and ONE definition of the attendance percentage that every screen, alert and report uses.
// `present` stays on the row (true for PRESENT and LATE) so every older reader keeps working.

export const MAX_RECORDS_PER_CALL = 500;
const DAY = 86_400_000;

export const ATTENDANCE_STATUSES = ["PRESENT", "LATE", "ABSENT", "EXCUSED"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

/** Below this a student is flagged; below the critical line the flag is red. One number, used everywhere. */
export const LOW_ATTENDANCE_THRESHOLD = 75;
export const CRITICAL_ATTENDANCE_THRESHOLD = 60;
/** A student who opens the class this many minutes after the start is marked late rather than present. */
export const LATE_GRACE_MINUTES = 10;
export const MAX_NOTE_LENGTH = 500;

/** The calendar day (UTC midnight) a session belongs to; the screen already sends UTC midnight. */
export function sessionDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export function dayKey(d: Date | string): string {
  return (typeof d === "string" ? new Date(d) : d).toISOString().slice(0, 10);
}

export function normaliseStatus(raw: unknown): AttendanceStatus | null {
  if (typeof raw !== "string") return null;
  const up = raw.trim().toUpperCase();
  return (ATTENDANCE_STATUSES as readonly string[]).includes(up) ? (up as AttendanceStatus) : null;
}

/** PRESENT and LATE both mean the student was there. */
export function isAttended(status: AttendanceStatus): boolean {
  return status === "PRESENT" || status === "LATE";
}

export type StoredRecord = { status?: string | null; present?: boolean | null };

/**
 * The status of a stored row. `status` wins, except that a row saying present:false can never count as attended:
 * rows written by code that predates the status column carry the column default (PRESENT) next to present:false.
 */
export function statusOf(r: StoredRecord): AttendanceStatus {
  const s = normaliseStatus(r.status);
  if (r.present === false && (s === null || s === "PRESENT" || s === "LATE")) return "ABSENT";
  if (s) return s;
  return r.present === false ? "ABSENT" : "PRESENT";
}

export type AttendanceEntry = {
  studentId: string;
  present?: boolean;
  status?: string;
  note?: string | null;
  minutesLate?: number | null;
};
export type NormalisedEntry = {
  studentId: string;
  status: AttendanceStatus;
  present: boolean;
  note: string | null;
  minutesLate: number | null;
};
export type AttendanceInput = AttendanceEntry[];
export type AttendanceCheck =
  | { ok: true; records: NormalisedEntry[]; day: Date }
  | { ok: false; message: string };

export function normaliseEntry(e: AttendanceEntry): NormalisedEntry | string {
  let status: AttendanceStatus;
  if (e.status !== undefined) {
    const s = normaliseStatus(e.status);
    if (!s)
      return `"${String(e.status).slice(0, 30)}" isn't an attendance status. Use present, late, absent or excused.`;
    status = s;
  } else if (typeof e.present === "boolean") {
    status = e.present ? "PRESENT" : "ABSENT";
  } else {
    return "Each student needs a status.";
  }
  // A caller sending both must not contradict itself (present:true with status ABSENT would store two truths).
  if (
    typeof e.present === "boolean" &&
    e.status !== undefined &&
    e.present !== isAttended(status)
  ) {
    return "A student can't be both present and absent.";
  }
  const note = e.note == null ? null : String(e.note).trim() || null;
  if (note && note.length > MAX_NOTE_LENGTH)
    return `A note can be at most ${MAX_NOTE_LENGTH} characters.`;
  let minutesLate: number | null = null;
  if (status === "LATE" && e.minutesLate != null) {
    if (!Number.isInteger(e.minutesLate) || e.minutesLate < 1 || e.minutesLate > 600)
      return "Minutes late must be a whole number from 1 to 600.";
    minutesLate = e.minutesLate;
  }
  return { studentId: e.studentId, status, present: isAttended(status), note, minutesLate };
}

export function checkAttendance(
  records: AttendanceInput,
  sessionDate: Date,
  now = new Date(),
): AttendanceCheck {
  if (records.length === 0) return { ok: false, message: "Choose at least one student." };
  if (records.length > MAX_RECORDS_PER_CALL)
    return { ok: false, message: `Mark at most ${MAX_RECORDS_PER_CALL} students at a time.` };
  const day = sessionDay(sessionDate);
  if (day.getTime() > sessionDay(now).getTime())
    return {
      ok: false,
      message: "You can't record attendance for a day that hasn't happened yet.",
    };
  if (now.getTime() - day.getTime() > 400 * DAY)
    return { ok: false, message: "That date is more than a year ago." };
  const seen = new Set<string>();
  const out: NormalisedEntry[] = [];
  for (const r of records) {
    if (seen.has(r.studentId)) return { ok: false, message: "A student is listed twice." };
    seen.add(r.studentId);
    const n = normaliseEntry(r);
    if (typeof n === "string") return { ok: false, message: n };
    out.push(n);
  }
  return { ok: true, records: out, day };
}

/** Students on the course who may be marked: anyone not withdrawn. Returns the ids that may NOT be marked. */
export function unmarkable(
  ids: string[],
  enrolments: { studentId: string; status: string }[],
): string[] {
  const ok = new Set(
    enrolments.filter((e) => e.status.toLowerCase() !== "withdrawn").map((e) => e.studentId),
  );
  return ids.filter((id) => !ok.has(id));
}

// ---- the one attendance percentage (ATT011) ------------------------------------------------------------

export type Rate = {
  sessions: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  /** present + late */ attended: number;
  /** sessions the student was expected at: excused sessions are not held against them */ counted: number;
  /** whole percent, or null when nothing counts yet */ rate: number | null;
};

export function attendanceRate(records: StoredRecord[]): Rate {
  const c = { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 } as Record<AttendanceStatus, number>;
  for (const r of records) c[statusOf(r)]++;
  const attended = c.PRESENT + c.LATE;
  const counted = attended + c.ABSENT;
  return {
    sessions: records.length,
    present: c.PRESENT,
    late: c.LATE,
    absent: c.ABSENT,
    excused: c.EXCUSED,
    attended,
    counted,
    rate: counted === 0 ? null : Math.round((attended / counted) * 100),
  };
}

export type RateBand = "ok" | "warn" | "critical";
export function rateBand(rate: number | null): RateBand | null {
  if (rate === null) return null;
  return rate >= LOW_ATTENDANCE_THRESHOLD
    ? "ok"
    : rate >= CRITICAL_ATTENDANCE_THRESHOLD
      ? "warn"
      : "critical";
}

// ---- live-class joins -> suggested status (ATT007) -------------------------------------------------------

/** What the join log suggests for one student. The trainer still reviews it before saving. */
export function suggestFromJoin(
  joinedAt: Date | null,
  scheduledAt: Date,
  graceMinutes = LATE_GRACE_MINUTES,
): { status: AttendanceStatus; minutesLate: number | null } {
  if (!joinedAt) return { status: "ABSENT", minutesLate: null };
  const lateBy = Math.round((joinedAt.getTime() - scheduledAt.getTime()) / 60_000);
  if (lateBy <= graceMinutes) return { status: "PRESENT", minutesLate: null };
  return { status: "LATE", minutesLate: Math.min(lateBy, 600) };
}

// ---- course summaries, history, analytics (ATT014/015/016/025) ----------------------------------------

export type RowIn = {
  studentId: string;
  sessionDate: Date | string;
  status?: string | null;
  present?: boolean | null;
};
export type PersonRef = { studentId: string; fullName: string; studentNumber: string };

export type StudentSummary = PersonRef & Rate & { band: RateBand | null };

/** One row per person on the roster (students with no records show sessions 0), lowest attendance first. */
export function courseSummary(roster: PersonRef[], rows: RowIn[]) {
  const byStudent = new Map<string, RowIn[]>();
  for (const r of rows) byStudent.set(r.studentId, [...(byStudent.get(r.studentId) ?? []), r]);
  const sessionDays = new Set(rows.map((r) => dayKey(r.sessionDate)));
  const students: StudentSummary[] = roster.map((p) => {
    const rate = attendanceRate(byStudent.get(p.studentId) ?? []);
    return { ...p, ...rate, band: rateBand(rate.rate) };
  });
  students.sort(
    (a, b) => (a.rate ?? 101) - (b.rate ?? 101) || a.fullName.localeCompare(b.fullName),
  );
  const overall = attendanceRate(
    rows.filter((r) => roster.some((p) => p.studentId === r.studentId)),
  );
  return {
    sessionCount: sessionDays.size,
    overall,
    students,
    belowThreshold: students.filter((s) => s.rate !== null && s.rate < LOW_ATTENDANCE_THRESHOLD)
      .length,
  };
}

/** Per-session figures, oldest first, for the attendance-over-time chart. */
export function bySession(rows: RowIn[]) {
  const days = new Map<string, RowIn[]>();
  for (const r of rows)
    days.set(dayKey(r.sessionDate), [...(days.get(dayKey(r.sessionDate)) ?? []), r]);
  return [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => ({ date, ...attendanceRate(list) }));
}

/** A student's own history: overall figure plus one figure per course. */
export function studentHistory<T extends StoredRecord & { courseId: string; courseTitle: string }>(
  rows: T[],
) {
  const per = new Map<string, { courseId: string; courseTitle: string; rows: T[] }>();
  for (const r of rows) {
    const e = per.get(r.courseId) ?? { courseId: r.courseId, courseTitle: r.courseTitle, rows: [] };
    e.rows.push(r);
    per.set(r.courseId, e);
  }
  const courses = [...per.values()]
    .map((e) => {
      const rate = attendanceRate(e.rows);
      return {
        courseId: e.courseId,
        courseTitle: e.courseTitle,
        ...rate,
        band: rateBand(rate.rate),
      };
    })
    .sort((a, b) => a.courseTitle.localeCompare(b.courseTitle));
  const overall = attendanceRate(rows);
  return { overall: { ...overall, band: rateBand(overall.rate) }, courses };
}

/** Most-missed weekday and the longest current run of absences, for a lecturer deciding where to intervene. */
export function absenceStreak(rows: RowIn[]): number {
  const ordered = [...rows].sort((a, b) =>
    dayKey(b.sessionDate).localeCompare(dayKey(a.sessionDate)),
  );
  let n = 0;
  for (const r of ordered) {
    const s = statusOf(r);
    if (s === "EXCUSED") continue;
    if (s === "ABSENT") n++;
    else break;
  }
  return n;
}

export function analytics(roster: PersonRef[], allRows: RowIn[]) {
  // Only people currently on the class list count, so the trend agrees with the course summary (a withdrawn student's
  // old absences used to pull the per-session figures down while the summary ignored them).
  const onRoster = new Set(roster.map((p) => p.studentId));
  const rows = allRows.filter((r) => onRoster.has(r.studentId));
  const summary = courseSummary(roster, rows);
  const perStudent = new Map<string, RowIn[]>();
  for (const r of rows) perStudent.set(r.studentId, [...(perStudent.get(r.studentId) ?? []), r]);
  const streaks = roster
    .map((p) => ({ ...p, streak: absenceStreak(perStudent.get(p.studentId) ?? []) }))
    .filter((s) => s.streak >= 2)
    .sort((a, b) => b.streak - a.streak || a.fullName.localeCompare(b.fullName));
  const trend = bySession(rows);
  const lastTwo = trend.slice(-2);
  const delta =
    lastTwo.length === 2 && lastTwo[0].rate !== null && lastTwo[1].rate !== null
      ? lastTwo[1].rate - lastTwo[0].rate
      : null;
  const bandCounts = { ok: 0, warn: 0, critical: 0, none: 0 };
  for (const s of summary.students) bandCounts[s.band ?? "none"]++;
  return {
    overall: summary.overall,
    sessionCount: summary.sessionCount,
    trend,
    bands: bandCounts,
    absenceStreaks: streaks,
    lastSessionChange: delta,
  };
}

// ---- exports (ATT017) ----------------------------------------------------------------------------------------

export const ATTENDANCE_CSV_HEADER = [
  "Date",
  "Student number",
  "Name",
  "Status",
  "Minutes late",
  "Note",
];

export function attendanceCsvRows(
  rows: (RowIn & {
    fullName: string;
    studentNumber: string;
    note?: string | null;
    minutesLate?: number | null;
  })[],
): (string | number | null)[][] {
  const sorted = [...rows].sort(
    (a, b) =>
      dayKey(a.sessionDate).localeCompare(dayKey(b.sessionDate)) ||
      a.fullName.localeCompare(b.fullName),
  );
  return [
    ATTENDANCE_CSV_HEADER,
    ...sorted.map((r) => [
      dayKey(r.sessionDate),
      r.studentNumber,
      r.fullName,
      statusOf(r),
      r.minutesLate ?? "",
      r.note ?? "",
    ]),
  ];
}

export const SUMMARY_CSV_HEADER = [
  "Student number",
  "Name",
  "Sessions",
  "Present",
  "Late",
  "Absent",
  "Excused",
  "Attendance %",
];

export function summaryCsvRows(students: StudentSummary[]): (string | number | null)[][] {
  return [
    SUMMARY_CSV_HEADER,
    ...students.map((s) => [
      s.studentNumber,
      s.fullName,
      s.sessions,
      s.present,
      s.late,
      s.absent,
      s.excused,
      s.rate ?? "",
    ]),
  ];
}

export function attendanceFileName(
  courseTitle: string,
  kind: "records" | "summary",
  today = new Date(),
): string {
  const slug =
    courseTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "course";
  return `attendance-${kind}-${slug}-${today.toISOString().slice(0, 10)}.csv`;
}
