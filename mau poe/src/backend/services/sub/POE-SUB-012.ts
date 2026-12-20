import { defineService } from "../../core/service";
export default defineService<
  {
    items: Array<{
      id: string;
      submittedAt: string;
      dueAt?: string;
      resubmission: boolean;
      itemCount: number;
      learnerFinalAttempt?: boolean;
    }>;
    asOf: string;
  },
  Array<{ id: string; score: number; reasons: string[] }>
>(
  {
    code: "POE-SUB-012",
    name: "Support review queues and workload allocation",
    roles: ["internal_assessor", "programme_coordinator", "centre_manager", "rpl_assessor"],
  },
  ({ items, asOf }) =>
    items
      .map((i) => {
        const age = (Date.parse(asOf) - Date.parse(i.submittedAt)) / 86400000;
        const reasons: string[] = [];
        let s = age;
        if (i.dueAt) {
          const left = (Date.parse(i.dueAt) - Date.parse(asOf)) / 86400000;
          if (left < 0) {
            s += 20;
            reasons.push("past review deadline");
          } else if (left <= 3) {
            s += 10;
            reasons.push("review deadline within 3 days");
          }
        }
        if (i.resubmission) {
          s += 4;
          reasons.push("resubmission");
        }
        if (i.learnerFinalAttempt) {
          s += 6;
          reasons.push("final attempt");
        }
        if (age > 7) reasons.push("waiting over a week");
        return { id: i.id, score: Math.round(s * 10) / 10, reasons };
      })
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)),
);
