import { defineService, ensure } from "../../core/service";
export interface In {
  current: string;
  next: string;
  reason: string;
  requestedBy: string;
  approvedBy?: string;
  bodyReference?: string;
  history: Array<{
    at: string;
    from: string;
    to: string;
    requestedBy: string;
    approvedBy: string;
    bodyReference: string;
  }>;
}
/** Two-person rule: approver must differ from requester and cite the assessment-body reference. */
export default defineService<In, { candidateNo: string; history: In["history"] }>(
  {
    code: "POE-ID-014",
    name: "Support approved candidate-number changes with complete audit history",
    roles: ["registrar", "system_admin"],
  },
  (i, ctx) => {
    ensure(i.next.trim() !== "" && i.next !== i.current, "new candidate number must differ");
    ensure(i.reason.trim().length >= 10, "reason required");
    ensure(
      !!i.approvedBy && i.approvedBy !== i.requestedBy,
      "approval by a different officer is required",
    );
    ensure(ctx.actor.id === i.approvedBy, "the approving officer must execute the change");
    ensure(
      !!i.bodyReference?.trim(),
      "assessment-body reference required (record as provided, never invented)",
    );
    return {
      candidateNo: i.next.trim(),
      history: [
        ...i.history,
        {
          at: ctx.now().toISOString(),
          from: i.current,
          to: i.next.trim(),
          requestedBy: i.requestedBy,
          approvedBy: i.approvedBy!,
          bodyReference: i.bodyReference!.trim(),
        },
      ],
    };
  },
);
