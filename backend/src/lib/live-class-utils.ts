// TP026 — small pure helpers for live-class timing and attendance dates.
import {
  attendanceRate,
  statusOf,
  suggestFromJoin,
  type AttendanceStatus,
} from "./attendance-rules.js";

export const JOIN_OPENS_MINUTES_BEFORE = 10;
export const STALE_LIVE_GRACE_MINUTES = 60;

export function sessionEndsAt(scheduledAt: Date, durationMinutes: number): Date {
  return new Date(scheduledAt.getTime() + durationMinutes * 60_000);
}

export function joinOpensAt(scheduledAt: Date): Date {
  return new Date(scheduledAt.getTime() - JOIN_OPENS_MINUTES_BEFORE * 60_000);
}

/** A session still marked LIVE long after it should have finished was never ended by its host. */
export function isStaleLive(
  status: string,
  scheduledAt: Date,
  durationMinutes: number,
  now = new Date(),
): boolean {
  if (status !== "LIVE") return false;
  return (
    now.getTime() >
    sessionEndsAt(scheduledAt, durationMinutes).getTime() + STALE_LIVE_GRACE_MINUTES * 60_000
  );
}

/**
 * The calendar day a session belongs to, in the institution's time zone, as a
 * UTC-midnight Date — the same convention the manual attendance page uses, so
 * a live-class attendance save and a manual one for the same day are the same record.
 */
export function sessionDay(d: Date, tz = process.env.INSTITUTION_TZ ?? "Africa/Nairobi"): Date {
  const ymd = d.toLocaleDateString("en-CA", { timeZone: tz }); // YYYY-MM-DD
  return new Date(`${ymd}T00:00:00.000Z`);
}

// ---------------------------------------------------------------------------------------------------------------
// A14 (ATT001, LIVE005, LIVE021, LIVE040) — what the join log and the saved attendance say about one class, and
// figures across a course's classes. Pure; the routes feed it rows.

/** A scheduled session whose whole slot (plus grace) has gone by without the host ever starting it. */
export function isMissed(
  status: string,
  scheduledAt: Date,
  durationMinutes: number,
  now = new Date(),
): boolean {
  if (status !== "SCHEDULED") return false;
  return (
    now.getTime() >
    sessionEndsAt(scheduledAt, durationMinutes).getTime() + STALE_LIVE_GRACE_MINUTES * 60_000
  );
}

export type ReportPerson = {
  studentId: string;
  userId: string;
  fullName: string;
  studentNumber?: string;
};
export type ReportJoin = { userId: string; joinedAt: Date };
export type ReportRecord = {
  studentId: string;
  status?: string | null;
  present?: boolean | null;
  note?: string | null;
  minutesLate?: number | null;
};

export function sessionReport(input: {
  scheduledAt: Date;
  roster: ReportPerson[];
  joins: ReportJoin[];
  records: ReportRecord[];
}) {
  const joinBy = new Map(input.joins.map((j) => [j.userId, j.joinedAt]));
  const recBy = new Map(input.records.map((r) => [r.studentId, r]));
  const rows = input.roster
    .map((p) => {
      const joinedAt = joinBy.get(p.userId) ?? null;
      const sug = suggestFromJoin(joinedAt, input.scheduledAt);
      const rec = recBy.get(p.studentId) ?? null;
      return {
        studentId: p.studentId,
        fullName: p.fullName,
        studentNumber: p.studentNumber ?? "",
        joined: joinedAt !== null,
        joinedAt,
        minutesAfterStart: joinedAt
          ? Math.round((joinedAt.getTime() - input.scheduledAt.getTime()) / 60_000)
          : null,
        suggestedStatus: sug.status as AttendanceStatus,
        suggestedMinutesLate: sug.minutesLate,
        recordedStatus: rec ? statusOf(rec) : null,
        recordedNote: rec?.note ?? null,
      };
    })
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
  const joined = rows.filter((r) => r.joined).length;
  return {
    enrolled: rows.length,
    joined,
    noShows: rows.length - joined,
    joinRate: rows.length === 0 ? null : Math.round((joined / rows.length) * 100),
    recorded: attendanceRate(
      rows.filter((r) => r.recordedStatus).map((r) => ({ status: r.recordedStatus })),
    ),
    notYetRecorded: rows.filter((r) => !r.recordedStatus).length,
    rows,
  };
}

export const SESSION_REPORT_CSV_HEADER = [
  "Student number",
  "Name",
  "Joined",
  "Minutes after start",
  "Recorded status",
  "Suggested status",
  "Note",
];
export function sessionReportCsvRows(
  rows: ReturnType<typeof sessionReport>["rows"],
): (string | number | null)[][] {
  return [
    SESSION_REPORT_CSV_HEADER,
    ...rows.map((r) => [
      r.studentNumber,
      r.fullName,
      r.joined ? "yes" : "no",
      r.minutesAfterStart ?? "",
      r.recordedStatus ?? "",
      r.suggestedStatus,
      r.recordedNote ?? "",
    ]),
  ];
}

export type AnalyticsSession = {
  status: string;
  scheduledAt: Date;
  durationMinutes: number;
  joinedCount: number;
  recordingUrl?: string | null;
  attendanceSyncedAt?: Date | null;
};

/** Figures across a course's (or a trainer's) live classes. joinedCount is students only — the host is not an attendee. */
export function liveAnalytics(sessions: AnalyticsSession[], enrolled: number, now = new Date()) {
  const held = sessions.filter((s) => s.status === "ENDED" || s.status === "LIVE");
  const cancelled = sessions.filter((s) => s.status === "CANCELLED").length;
  const upcoming = sessions.filter(
    (s) => s.status === "SCHEDULED" && s.scheduledAt.getTime() > now.getTime(),
  ).length;
  const missed = sessions.filter((s) =>
    isMissed(s.status, s.scheduledAt, s.durationMinutes, now),
  ).length;
  const rates =
    enrolled > 0
      ? held.map((s) => Math.min(100, Math.round((s.joinedCount / enrolled) * 100)))
      : [];
  const avg = rates.length ? Math.round(rates.reduce((a, b) => a + b, 0) / rates.length) : null;
  const minutes = held.reduce((a, s) => a + s.durationMinutes, 0);
  return {
    total: sessions.length,
    held: held.length,
    upcoming,
    cancelled,
    missed,
    averageJoinRate: avg,
    hoursTaught: Math.round((minutes / 60) * 10) / 10,
    withRecording: held.filter((s) => !!s.recordingUrl).length,
    attendanceNotSaved: held.filter((s) => s.status === "ENDED" && !s.attendanceSyncedAt).length,
  };
}
