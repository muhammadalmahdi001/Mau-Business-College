import { defineService } from "../../core/service";
export default defineService<
  {
    items: Array<{
      id: string;
      critical: boolean;
      response: "yes" | "no" | "na";
      comment?: string;
    }>;
    minNonCriticalPct?: number;
  },
  {
    recommendation: "met" | "not_met" | "incomplete";
    criticalFailed: string[];
    nonCriticalPct: number;
    problems: string[];
  }
>(
  {
    code: "POE-EVID-016",
    name: "Capture completed observation checklists",
    roles: ["trainer", "internal_assessor", "attachment_supervisor", "rpl_assessor"],
  },
  ({ items, minNonCriticalPct = 80 }) => {
    const problems: string[] = [];
    const crit = items.filter((i) => i.critical);
    const non = items.filter((i) => !i.critical && i.response !== "na");
    for (const i of items) {
      if (i.critical && i.response === "na") problems.push(`${i.id}: critical item cannot be N/A`);
      if (i.response === "no" && !(i.comment ?? "").trim())
        problems.push(`${i.id}: comment required for 'no'`);
    }
    const failed = crit.filter((i) => i.response === "no").map((i) => i.id);
    const pct = non.length
      ? Math.round((non.filter((i) => i.response === "yes").length / non.length) * 1000) / 10
      : 100;
    return {
      recommendation: problems.length
        ? "incomplete"
        : failed.length || pct < minNonCriticalPct
          ? "not_met"
          : "met",
      criticalFailed: failed,
      nonCriticalPct: pct,
      problems,
    };
  },
);
