import { defineService, ensure } from "../../core/service";
import { isoOk } from "../../core/validate";

export interface MoreEvidenceInput {
  portfolioState: string;
  portfolioCriterionIds: string[];
  request: {
    criterionIds: string[];
    description: string;
    dueOn: string;
    acceptableEvidenceKinds?: string[];
  };
  openRequests: number;
  maxOpenRequests: number;
  minNoticeDays?: number;
}
export interface MoreEvidenceOutput {
  record: {
    requestedBy: string;
    criterionIds: string[];
    description: string;
    dueOn: string;
    acceptableEvidenceKinds: string[];
    nextState: "returned";
  };
  warnings: string[];
}

/** Records an assessor's request for additional evidence against specific criteria, with fair notice and a cap on concurrent requests. */
export default defineService<MoreEvidenceInput, MoreEvidenceOutput>(
  {
    code: "POE-SUB-013",
    name: "Support requests for additional evidence",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor"],
  },
  (
    {
      portfolioState,
      portfolioCriterionIds,
      request,
      openRequests,
      maxOpenRequests,
      minNoticeDays = 3,
    },
    ctx,
  ) => {
    ensure(
      portfolioState === "under_review",
      `evidence can only be requested while the portfolio is under review (it is ${portfolioState})`,
    );
    ensure(request.criterionIds.length > 0, "name the criteria that need more evidence");
    const unknown = request.criterionIds.filter((c) => !portfolioCriterionIds.includes(c));
    ensure(unknown.length === 0, `criteria not in this portfolio: ${unknown.join(", ")}`);
    ensure(request.description.trim().length >= 20, "say what is needed (20+ characters)");
    ensure(isoOk(request.dueOn), "due date must be valid");
    const notice = (Date.parse(request.dueOn) - ctx.now().getTime()) / 86400000;
    ensure(notice >= minNoticeDays, `the learner must have at least ${minNoticeDays} days' notice`);
    ensure(
      openRequests < maxOpenRequests,
      `${openRequests} requests are already open; the limit is ${maxOpenRequests}`,
    );
    const warnings = notice > 42 ? ["due date is more than six weeks away"] : [];
    return {
      record: {
        requestedBy: ctx.actor.id,
        criterionIds: [...new Set(request.criterionIds)],
        description: request.description.trim(),
        dueOn: request.dueOn,
        acceptableEvidenceKinds: request.acceptableEvidenceKinds ?? [],
        nextState: "returned",
      },
      warnings,
    };
  },
);
