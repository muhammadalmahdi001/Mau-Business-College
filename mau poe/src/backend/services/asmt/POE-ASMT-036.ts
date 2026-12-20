import { defineService } from "../../core/service";
export default defineService<
  {
    tools: Array<{
      id: string;
      version: number;
      status: string;
      lastReviewedOn: string;
      usesLast12Months: number;
      curriculumRetired?: boolean;
    }>;
    reviewEveryMonths: number;
    asOf: string;
  },
  Array<{
    id: string;
    action: "ok" | "review_due" | "review_overdue" | "recommend_retire";
    dueOn: string;
    reason: string;
  }>
>(
  {
    code: "POE-ASMT-036",
    name: "Support assessment tool review and retirement",
    roles: ["qa_officer", "internal_verifier", "programme_coordinator"],
  },
  ({ tools, reviewEveryMonths, asOf }) =>
    tools
      .filter((t) => t.status === "approved")
      .map((t) => {
        const d = new Date(t.lastReviewedOn);
        d.setUTCMonth(d.getUTCMonth() + reviewEveryMonths);
        const due = d.toISOString().slice(0, 10);
        const over = Math.floor((Date.parse(asOf) - Date.parse(due)) / 86400000);
        if (t.curriculumRetired)
          return {
            id: t.id,
            action: "recommend_retire" as const,
            dueOn: due,
            reason: "curriculum version retired",
          };
        if (t.usesLast12Months === 0 && over > 0)
          return {
            id: t.id,
            action: "recommend_retire" as const,
            dueOn: due,
            reason: "unused for 12 months and review overdue",
          };
        if (over > 0)
          return {
            id: t.id,
            action: "review_overdue" as const,
            dueOn: due,
            reason: `${over} days overdue`,
          };
        if (over > -30)
          return {
            id: t.id,
            action: "review_due" as const,
            dueOn: due,
            reason: "due within 30 days",
          };
        return { id: t.id, action: "ok" as const, dueOn: due, reason: "current" };
      }),
);
