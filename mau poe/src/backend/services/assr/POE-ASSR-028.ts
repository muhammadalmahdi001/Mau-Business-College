import { defineService } from "../../core/service";
import { median, round1 } from "../../core/validate";
export default defineService<
  {
    reviews: Array<{ assessorId: string; submittedAt: string; decidedAt?: string }>;
    slaDays: number;
    asOf: string;
  },
  Array<{
    assessorId: string;
    completed: number;
    pending: number;
    medianDays: number;
    breaches: number;
    oldestPendingDays: number;
  }>
>(
  {
    code: "POE-ASSR-028",
    name: "Support assessor workload and turnaround reports",
    roles: ["programme_coordinator", "qa_officer", "centre_manager", "institution_admin"],
    covers: ["POE-ASSR-003", "POE-REP-011"],
  },
  ({ reviews, slaDays, asOf }) => {
    const by = new Map<string, typeof reviews>();
    for (const r of reviews) by.set(r.assessorId, [...(by.get(r.assessorId) ?? []), r]);
    const d = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86400000;
    return [...by]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([assessorId, rs]) => {
        const done = rs.filter((r) => r.decidedAt);
        const pend = rs.filter((r) => !r.decidedAt);
        const days = done.map((r) => d(r.submittedAt, r.decidedAt!));
        return {
          assessorId,
          completed: done.length,
          pending: pend.length,
          medianDays: round1(median(days)),
          breaches:
            days.filter((x) => x > slaDays).length +
            pend.filter((r) => d(r.submittedAt, asOf) > slaDays).length,
          oldestPendingDays: pend.length
            ? Math.floor(Math.max(...pend.map((r) => d(r.submittedAt, asOf))))
            : 0,
        };
      });
  },
);
