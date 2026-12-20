import { defineService, ensure } from "../../core/service";
import { addWorkingDays } from "../../core/validate";
export default defineService<
  {
    portfolioId: string;
    requests: Array<{ criterionId: string; description: string; acceptableKinds: string[] }>;
    requestedOn: string;
    dueOn?: string;
    openRequests: number;
    maxOpen?: number;
  },
  {
    request: {
      portfolioId: string;
      items: Array<{ criterionId: string; description: string; acceptableKinds: string[] }>;
      dueOn: string;
      by: string;
    };
    learnerMessage: string;
  }
>(
  {
    code: "POE-ASSR-012",
    name: "Support requests for supplementary evidence",
    roles: ["internal_assessor", "rpl_assessor"],
    covers: ["POE-SUB-013"],
  },
  (i, ctx) => {
    ensure(i.requests.length > 0, "list what is needed");
    ensure(i.openRequests < (i.maxOpen ?? 3), "too many open supplementary requests");
    for (const r of i.requests) {
      ensure(
        r.description.trim().length >= 20,
        `${r.criterionId}: describe the evidence needed (20+ characters)`,
      );
      ensure(r.acceptableKinds.length > 0, `${r.criterionId}: name acceptable evidence types`);
    }
    const min = addWorkingDays(i.requestedOn, 5);
    const due = i.dueOn ?? min;
    ensure(due >= min, "allow at least 5 working days");
    return {
      request: { portfolioId: i.portfolioId, items: i.requests, dueOn: due, by: ctx.actor.id },
      learnerMessage: `Additional evidence is requested for ${i.requests.length} criterion(s) by ${due.slice(0, 10)}.`,
    };
  },
);
