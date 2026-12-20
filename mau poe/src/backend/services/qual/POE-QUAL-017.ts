import { defineService, ensure } from "../../core/service";
import { addWorkingDays } from "../../core/validate";
export default defineService<
  {
    evidenceId: string;
    criterionIds: string[];
    reason: string;
    requestedOn: string;
    dueOn?: string;
    minNoticeWorkingDays?: number;
    priorRequests: number;
    maxRequests?: number;
  },
  {
    request: {
      evidenceId: string;
      criterionIds: string[];
      reason: string;
      dueOn: string;
      requestNo: number;
      by: string;
    };
  }
>(
  {
    code: "POE-QUAL-017",
    name: "Support follow-up demonstrations when evidence is insufficient",
    roles: ["internal_assessor", "rpl_assessor"],
  },
  (i, ctx) => {
    ensure(i.criterionIds.length > 0, "name the criteria to be demonstrated");
    ensure(i.reason.trim().length >= 20, "explain why a demonstration is needed");
    ensure(
      i.priorRequests < (i.maxRequests ?? 2),
      "maximum follow-up requests reached; refer to the coordinator",
    );
    const min = addWorkingDays(i.requestedOn, i.minNoticeWorkingDays ?? 3);
    const due = i.dueOn ?? min;
    ensure(
      due >= min,
      `learner must have at least ${i.minNoticeWorkingDays ?? 3} working days notice`,
    );
    return {
      request: {
        evidenceId: i.evidenceId,
        criterionIds: i.criterionIds,
        reason: i.reason,
        dueOn: due,
        requestNo: i.priorRequests + 1,
        by: ctx.actor.id,
      },
    };
  },
);
