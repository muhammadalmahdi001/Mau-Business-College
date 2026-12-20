import { defineService } from "../../core/service";
export default defineService<
  { assessorName: string; portfolios: Array<{ id: string; programme: string; dueOn?: string }> },
  { subject: string; body: string; count: number; nearestDue?: string }
>(
  { code: "POE-NOT-006", name: "Notify assessors of assigned portfolios", roles: "any" },
  ({ assessorName, portfolios }) => {
    const due = portfolios
      .map((p) => p.dueOn)
      .filter(Boolean)
      .sort() as string[];
    const progs = [...new Set(portfolios.map((p) => p.programme))];
    return {
      subject: `${portfolios.length} portfolio(s) assigned to you`,
      body: `Hello ${assessorName.split(" ")[0]}, ${portfolios.length} portfolio(s) were assigned across ${progs.join(", ")}.${due.length ? ` Earliest due date: ${due[0]}.` : ""}`,
      count: portfolios.length,
      nearestDue: due[0],
    };
  },
);
