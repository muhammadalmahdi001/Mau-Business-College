import { defineService } from "../../core/service";
export interface Check {
  id: string;
  label: string;
  kind:
    | "min_coverage_pct"
    | "no_open_returns"
    | "declarations_signed"
    | "practical_tasks_done"
    | "min_workplace_hours";
}
export default defineService<
  {
    checks: Array<Check & { threshold?: number }>;
    facts: {
      coveragePct: number;
      openReturns: number;
      declarationsSigned: boolean;
      practicalOutstanding: number;
      workplaceHours: number;
    };
  },
  { ready: boolean; results: Array<{ id: string; label: string; pass: boolean; detail: string }> }
>(
  {
    code: "POE-CONT-019",
    name: "Support configurable readiness checks",
    roles: "any",
    covers: ["POE-SUB-001", "POE-SUB-005", "POE-SUB-023"],
  },
  ({ checks, facts }) => {
    const results = checks.map((c) => {
      let pass = false;
      let d = "";
      switch (c.kind) {
        case "min_coverage_pct":
          pass = facts.coveragePct >= (c.threshold ?? 100);
          d = `${facts.coveragePct}% vs ${c.threshold ?? 100}%`;
          break;
        case "no_open_returns":
          pass = facts.openReturns === 0;
          d = `${facts.openReturns} open`;
          break;
        case "declarations_signed":
          pass = facts.declarationsSigned;
          d = pass ? "signed" : "unsigned";
          break;
        case "practical_tasks_done":
          pass = facts.practicalOutstanding === 0;
          d = `${facts.practicalOutstanding} outstanding`;
          break;
        case "min_workplace_hours":
          pass = facts.workplaceHours >= (c.threshold ?? 0);
          d = `${facts.workplaceHours}h vs ${c.threshold ?? 0}h`;
          break;
      }
      return { id: c.id, label: c.label, pass, detail: d };
    });
    return { ready: results.every((r) => r.pass), results };
  },
);
