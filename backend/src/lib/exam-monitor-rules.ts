// A28 EXM044 — live exam-session monitor. Pure row builder. Advisory: nothing here locks a student out.
export type LiveSessionIn = {
  sessionId: string;
  assessment: string;
  course: string;
  student: string;
  studentNumber: string;
  startedAt: Date;
  durationMinutes: number | null;
  flags: { severity: string; reviewedAt: Date | null }[];
  lastActivityAt: Date | null;
  tabHiddenCount: number;
};
export const LIVE_WINDOW_HOURS = 12;
export const IDLE_MINUTES = 10;

export function liveSessionRows(items: LiveSessionIn[], now = new Date()) {
  return items
    .map((s) => {
      const elapsed = Math.max(0, Math.round((now.getTime() - s.startedAt.getTime()) / 60000));
      const unreviewed = s.flags.filter((f) => !f.reviewedAt);
      const critical = unreviewed.filter((f) => f.severity === "critical").length;
      const idle = s.lastActivityAt
        ? Math.round((now.getTime() - s.lastActivityAt.getTime()) / 60000)
        : null;
      const overrun = s.durationMinutes != null && elapsed > s.durationMinutes + 5;
      const attention =
        critical > 0
          ? "Critical flag: review now"
          : overrun
            ? "Past time limit"
            : unreviewed.length >= 3
              ? "Several unreviewed flags"
              : idle !== null && idle >= IDLE_MINUTES
                ? "No activity signal"
                : "OK";
      return {
        sessionId: s.sessionId,
        assessment: s.assessment,
        course: s.course,
        student: s.student,
        studentNumber: s.studentNumber,
        startedAt: s.startedAt.toISOString(),
        elapsedMinutes: elapsed,
        timeLimitMinutes: s.durationMinutes,
        unreviewedFlags: unreviewed.length,
        criticalFlags: critical,
        tabHidden: s.tabHiddenCount,
        minutesSinceActivity: idle,
        attention,
      };
    })
    .sort(
      (a, b) =>
        Number(a.attention === "OK") - Number(b.attention === "OK") ||
        b.criticalFlags - a.criticalFlags ||
        b.elapsedMinutes - a.elapsedMinutes,
    );
}
