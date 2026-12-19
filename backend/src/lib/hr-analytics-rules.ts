// B2 HRM-001/004/011/013/014 — pure workforce analytics: absence patterns, lateness, hiring funnel, contract horizon, rating spread.
import {
  bradford,
  bradfordBand,
  daysBetween,
  median,
  pct,
  round,
  countBy,
  groupBy,
} from "./b2-stats-rules.js";

export type LeaveFact = {
  userId: string;
  leaveType: string;
  startDate: Date;
  endDate: Date;
  days: number;
  status: string;
};
export type AttFact = { userId: string; status: string; day: Date };

/** Separate spells of approved sickness-type leave per person in the window, scored with the Bradford factor. */
export function absencePatterns(leave: LeaveFact[], from: Date, to: Date, sickTypes = ["sick"]) {
  const sick = leave.filter(
    (l) =>
      l.status === "approved" &&
      sickTypes.includes(l.leaveType) &&
      l.endDate >= from &&
      l.startDate <= to,
  );
  return [...groupBy(sick, (l) => l.userId).entries()]
    .map(([userId, rows]) => {
      const days = rows.reduce((a, r) => a + r.days, 0);
      const score = bradford(rows.length, days);
      return { userId, spells: rows.length, days, score, band: bradfordBand(score) };
    })
    .sort((a, b) => b.score - a.score);
}

/** Days when more than `limit` people of the same group are away at once. Groups are supplied by the caller (department, team). */
export function clashes(
  leave: LeaveFact[],
  groupOf: (userId: string) => string | null,
  from: Date,
  to: Date,
  limit: number,
) {
  const out: { group: string; day: string; away: number }[] = [];
  const approved = leave.filter((l) => l.status === "approved");
  for (let t = from.getTime(); t <= to.getTime(); t += 86_400_000) {
    const day = new Date(t);
    if (day.getUTCDay() === 0 || day.getUTCDay() === 6) continue;
    const per = countBy(
      approved.filter((l) => l.startDate <= day && l.endDate >= day),
      (l) => groupOf(l.userId) ?? "unassigned",
    );
    for (const [group, away] of Object.entries(per))
      if (away > limit) out.push({ group, day: day.toISOString().slice(0, 10), away });
  }
  return out;
}

export function latenessByPerson(att: AttFact[], minDays = 5) {
  return [...groupBy(att, (a) => a.userId).entries()]
    .map(([userId, rows]) => {
      const worked = rows.filter((r) => r.status === "present" || r.status === "late").length;
      const late = rows.filter((r) => r.status === "late").length;
      return {
        userId,
        worked,
        late,
        latePct: pct(late, worked),
        absent: rows.filter((r) => r.status === "absent").length,
      };
    })
    .filter((r) => r.worked >= minDays)
    .sort((a, b) => b.latePct - a.latePct);
}

export type CandidateFact = { stage: string; vacancyId: string; createdAt: Date; updatedAt: Date };
const FUNNEL = ["applied", "shortlisted", "interview", "offer", "hired"] as const;
const RANK: Record<string, number> = {
  applied: 0,
  shortlisted: 1,
  interview: 2,
  offer: 3,
  hired: 4,
};

/** Cumulative funnel: someone now at "offer" has passed shortlisted and interview. Rejected and withdrawn people are not counted past applied. */
export function hiringFunnel(cands: CandidateFact[]) {
  return FUNNEL.map((stage) => {
    const reached = cands.filter((c) => (RANK[c.stage] ?? 0) >= RANK[stage]).length;
    return { stage, reached, passPct: pct(reached, cands.length) };
  });
}
export const timeToHireDays = (cands: CandidateFact[]) =>
  round(
    median(
      cands.filter((c) => c.stage === "hired").map((c) => daysBetween(c.createdAt, c.updatedAt)),
    ),
  );

export type ContractFact = {
  userId: string;
  endDate: Date | null;
  status: string;
  contractType: string;
};
export function contractHorizon(contracts: ContractFact[], now: Date) {
  const active = contracts.filter((c) => c.status === "active" && c.endDate);
  const within = (d: number) =>
    active.filter(
      (c) =>
        (c.endDate as Date).getTime() - now.getTime() <= d * 86_400_000 &&
        (c.endDate as Date) >= now,
    ).length;
  return {
    activeFixedTerm: active.length,
    expired: contracts.filter((c) => c.status === "active" && c.endDate && c.endDate < now).length,
    in30: within(30),
    in60: within(60),
    in90: within(90),
  };
}

export function ratingSpread(rows: { rating: string | null }[]) {
  const c = countBy(
    rows.filter((r) => r.rating),
    (r) => r.rating as string,
  );
  const total = Object.values(c).reduce((a, b) => a + b, 0);
  return Object.entries(c)
    .map(([rating, count]) => ({ rating, count, sharePct: pct(count, total) }))
    .sort((a, b) => b.count - a.count);
}
