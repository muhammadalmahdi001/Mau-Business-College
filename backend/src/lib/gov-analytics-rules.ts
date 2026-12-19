// B2 BRD-003/012/015/020 and DIR-027 — pure governance analytics: objective roll-up, member attendance, COI compliance, pack read rate, exception ageing.
import { daysBetween, pct, round, mean, countBy, groupBy } from "./b2-stats-rules.js";

export type ObjFact = {
  perspective: string;
  status: string;
  progress: number;
  startDate: Date;
  targetDate: Date;
};

/** Progress expected by `now` if work were spread evenly between start and target (0..100). */
export function expectedProgress(o: Pick<ObjFact, "startDate" | "targetDate">, now: Date): number {
  const span = o.targetDate.getTime() - o.startDate.getTime();
  if (span <= 0) return 100;
  return Math.max(
    0,
    Math.min(100, Math.round(((now.getTime() - o.startDate.getTime()) / span) * 100)),
  );
}

/** Behind schedule = more than `slack` points under the even-pace line while the objective is still live. */
export const behindSchedule = (o: ObjFact, now: Date, slack = 15) =>
  !["achieved", "dropped"].includes(o.status) && o.progress + slack < expectedProgress(o, now);

export function rollUp(objs: ObjFact[], now: Date) {
  return [...groupBy(objs, (o) => o.perspective).entries()]
    .map(([perspective, rows]) => ({
      perspective,
      objectives: rows.length,
      avgProgress: Math.round(mean(rows.map((r) => r.progress))),
      atRisk: rows.filter((r) => r.status === "at_risk" || r.status === "off_track").length,
      behind: rows.filter((r) => behindSchedule(r, now)).length,
      achieved: rows.filter((r) => r.status === "achieved").length,
    }))
    .sort((a, b) => b.behind - a.behind);
}

export type AttRow = { userId: string; status: string };
export function memberAttendance(rows: AttRow[]) {
  return [...groupBy(rows, (r) => r.userId).entries()]
    .map(([userId, l]) => {
      const present = l.filter((r) => r.status === "present").length;
      return {
        userId,
        meetings: l.length,
        present,
        apologies: l.filter((r) => r.status === "apology").length,
        absent: l.filter((r) => r.status === "absent").length,
        attendancePct: pct(present, l.length),
      };
    })
    .sort((a, b) => a.attendancePct - b.attendancePct);
}

/** Share of the board that has made a declaration in the year, plus how many are still waiting for a reviewer. */
export function coiCompliance(
  members: string[],
  decls: { userId: string; scope: string; status: string; declaredAt: Date }[],
  year: number,
) {
  const annual = new Set(
    decls
      .filter((d) => d.scope === "annual" && d.declaredAt.getUTCFullYear() === year)
      .map((d) => d.userId),
  );
  return {
    members: members.length,
    declared: members.filter((m) => annual.has(m)).length,
    missing: members.filter((m) => !annual.has(m)),
    compliancePct: pct(members.filter((m) => annual.has(m)).length, members.length),
    awaitingReview: decls.filter((d) => d.status === "declared").length,
  };
}

export function packReadRate(board: string[], opens: { userId: string; action: string }[]) {
  const seen = new Set(opens.map((o) => o.userId));
  return {
    board: board.length,
    opened: board.filter((b) => seen.has(b)).length,
    readPct: pct(board.filter((b) => seen.has(b)).length, board.length),
    downloads: opens.filter((o) => o.action === "download").length,
  };
}

export function exceptionAgeing(
  rows: { status: string; riskLevel: string; createdAt: Date; expiresAt: Date | null }[],
  now: Date,
) {
  const live = rows.filter((r) => r.status === "approved");
  return {
    byStatus: countBy(rows, (r) => r.status),
    live: live.length,
    expiringIn14: live.filter(
      (r) => r.expiresAt && daysBetween(now, r.expiresAt) <= 14 && r.expiresAt >= now,
    ).length,
    longRunning: live.filter((r) => daysBetween(r.createdAt, now) > 90).length,
    highRiskLive: live.filter((r) => r.riskLevel === "high" || r.riskLevel === "critical").length,
    avgAgeDays: round(mean(live.map((r) => daysBetween(r.createdAt, now)))),
  };
}
