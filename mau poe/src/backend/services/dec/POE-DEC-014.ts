import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    decision: {
      unitId: string;
      learnerId: string;
      outcome: string;
      decisionId: string;
      status: string;
    };
    approvalRequired: boolean;
    existingPending?: string[];
  },
  {
    payload: {
      studentId: string;
      unitId: string;
      outcome: string;
      sourceId: string;
      asPending: boolean;
    };
    idempotencyKey: string;
  }
>(
  {
    code: "POE-DEC-014",
    name: "Submit results as pending recommendations where approval is required",
    roles: ["internal_assessor", "internal_verifier", "registrar"],
    covers: ["POE-DEC-013", "POE-INT-005"],
  },
  ({ decision: d, approvalRequired, existingPending = [] }) => {
    const key = `poe-dec:${d.decisionId}`;
    ensure(!existingPending.includes(key), "this decision has already been sent to the gradebook");
    const pending = approvalRequired && d.status !== "final";
    return {
      payload: {
        studentId: d.learnerId,
        unitId: d.unitId,
        outcome: d.outcome,
        sourceId: d.decisionId,
        asPending: pending || approvalRequired,
      },
      idempotencyKey: key,
    };
  },
);
