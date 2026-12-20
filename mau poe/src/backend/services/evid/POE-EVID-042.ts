import { defineService, ensure, conflict } from "../../core/service";
export default defineService<
  {
    evidence: { status: string; submittedAt?: string; resubmissions: number };
    action: "withdraw" | "resubmit";
    reason: string;
    maxResubmissions?: number;
    underReview?: boolean;
  },
  { status: string; resubmissions: number }
>(
  {
    code: "POE-EVID-042",
    name: "Support withdrawal and resubmission under controlled rules",
    roles: ["student", "trainer"],
  },
  ({ evidence: e, action, reason, maxResubmissions = 3, underReview }) => {
    ensure(reason.trim().length >= 5, "reason required");
    if (action === "withdraw") {
      if (underReview)
        throw conflict(
          "evidence under active review cannot be withdrawn; ask the assessor to return it",
        );
      ensure(
        ["submitted", "returned"].includes(e.status),
        "only submitted or returned evidence can be withdrawn",
      );
      return { status: "withdrawn", resubmissions: e.resubmissions };
    }
    ensure(
      ["withdrawn", "returned"].includes(e.status),
      "only withdrawn or returned evidence can be resubmitted",
    );
    ensure(e.resubmissions < maxResubmissions, "resubmission limit reached");
    return { status: "submitted", resubmissions: e.resubmissions + 1 };
  },
);
